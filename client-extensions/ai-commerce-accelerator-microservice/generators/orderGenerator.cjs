const BaseGenerator = require('./baseGenerator.cjs');
const {
  createERC,
  isoNow,
  resolveErrorReference,
} = require('../utils/misc.cjs');
const { ERC_PREFIX, WORKFLOW_STEPS } = require('../utils/constants.cjs');
const { orderableSkus } = require('../utils/orderableSkus.cjs');
const { completeGenerationStep } = require('../utils/generationShortfall.cjs');
const {
  uniqueOrderERC,
  withUniqueOrderERCs,
} = require('../utils/orderErc.cjs');

const {
  ANY,
  eligibleOrderAccounts,
  noEligibleAccountsMessage,
} = require('../utils/accountTypes.cjs');

const {
  AICA_OWNED,
  EVERYTHING_INCLUDING_DATA_AICA_DID_NOT_CREATE,
} = require('../utils/ownershipScope.cjs');

const S = WORKFLOW_STEPS;

/**
 * OrderGenerator - Specialized orchestrator for commerce order generation.
 */
class OrderGenerator extends BaseGenerator {
  constructor(ctx) {
    super(ctx);

    this.steps = {
      [S.GENERATE_ORDER_DATA]: this._runOrderDataGenerationStep.bind(this),
      [S.CREATE_ORDERS]: this._runOrderCreationStep.bind(this),
      [S.SUBFLOW_ORDERS]: this._runSubflowOrdersStep.bind(this),
      [S.SYNC_DELAY_ORDERS]: (sId) =>
        this._runAdaptiveSyncDelayStep(
          sId,
          S.SYNC_DELAY_ORDERS,
          // Asks whether any product has appeared yet, so it reads products.
          // It used to call getProductsWithSkus, which was cheap only because
          // that method's SKU half requested `<liferay>/undefined` and swallowed
          // the failure. SDK #199 fixed that properly, and the SKU half now
          // sweeps every page of the catalogue's SKUs - for data this discards,
          // once per poll. getProductsWithSkus also throws when SKUs cannot be
          // read, which would fail a product-existence check for a reason it is
          // not asking about (#866).
          async (config) => {
            const res = await this.liferay.getProducts(config, {
              catalogId: config.catalogId,
              pageSize: 1,
            });
            return (res.items || []).length > 0;
          }
        ),
    };
  }

  async _runSubflowOrdersStep(sessionId) {
    const session = await this.persistence.getSession(sessionId);
    const { config, options } = session.context;

    this.logger.info('Enqueuing generate-orders job for subflow', {
      sessionId,
      correlationId: session.correlationId,
    });

    try {
      await this.ctx.queue.add('data-generation', 'generate-orders', {
        config,
        options: {
          ...options,
          count: options.orderCount || options.count || 1,
        },
        correlationId: session.correlationId,
      });

      await this.completeSyncStep(sessionId, S.SUBFLOW_ORDERS, 'SYNCHRONOUS');
    } catch (error) {
      const errorReferenceCode =
        resolveErrorReference(error) || createERC(ERC_PREFIX.ERROR);
      this.logger.error(`Failed to enqueue orders subflow: ${error.message}`, {
        sessionId,
        errorReferenceCode,
        error,
      });
      await this.persistence.createBatch({
        erc: createERC(ERC_PREFIX.BATCH),
        sessionId,
        stepKey: S.SUBFLOW_ORDERS,
        status: 'FAILED',
      });
      throw error;
    }
  }

  async runWorkflow(config, options) {
    const steps = [
      { name: S.SYNC_DELAY_ORDERS, type: 'sync' },
      {
        name: S.GENERATE_ORDER_DATA,
        type: 'sync',
        dependsOn: [S.CREATE_PRODUCTS, S.CREATE_ACCOUNTS],
      },
      { name: S.CREATE_ORDERS, type: 'sync' },
    ];

    const totals = {
      orders: options.orderCount || 0,
    };

    return super.runWorkflow(config, options, 'orders', steps, totals);
  }

  async _runOrderDataGenerationStep(sessionId) {
    const session = await this.persistence.getSession(sessionId);
    const { config, options, orderDataList: existingList } = session.context;

    this.logger.info('Starting order data generation step', {
      sessionId,
      correlationId: session.correlationId,
    });

    // IMPORT MODE: If data is already provided in the context, skip generation
    if (existingList && existingList.length > 0) {
      this.logger.info(
        `Skipping order data generation (Import Mode: ${existingList.length} items). Self-healing SKU mappings...`,
        { sessionId }
      );

      let normalized;
      // One registry for both the self-healing path and its fallback, so a
      // duplicate cannot slip through whichever branch runs.
      const seenOrderERCs = new Set();
      try {
        // Synchronously fetch real-time SQL-consistent products and SKUs from Liferay
        const { products } = await this.getProductsAndAccounts(
          config,
          session.context
        );

        normalized = existingList.map((o) => {
          const orderItems = (o.orderItems || o.items || []).map((item) => {
            const itemSkuCode = item.sku || item.skuExternalReferenceCode;

            // Look for a product whose ERC matches the item SKU prefix or matches the product directly
            const matchingProduct =
              products.find((p) => {
                const productERC = p.externalReferenceCode || '';
                // Match SKU prefixes like 'SKU-ELE-001' with product ERCs containing 'SKU-ELE-001'
                return (
                  productERC.includes(itemSkuCode) ||
                  itemSkuCode.includes(productERC)
                );
              }) || products[0];

            let finalSku = itemSkuCode;
            if (
              matchingProduct &&
              matchingProduct.skus &&
              matchingProduct.skus.length > 0
            ) {
              // Find a purchasable SKU, or fallback to the first SKU
              const purchasable =
                matchingProduct.skus.find((s) => s.purchasable) ||
                matchingProduct.skus[0];
              finalSku = purchasable.sku || purchasable.externalReferenceCode;
            }

            return {
              ...item,
              sku: finalSku,
              skuExternalReferenceCode: finalSku,
            };
          });

          return {
            ...o,
            externalReferenceCode: uniqueOrderERC(
              o.externalReferenceCode,
              seenOrderERCs
            ),
            orderItems,
          };
        });
      } catch (err) {
        this.logger.warn(
          `Failed to self-heal SKU mappings: ${err.message}. Falling back to standard normalization.`,
          { sessionId }
        );
        normalized = existingList.map((o) => ({
          ...o,
          externalReferenceCode: uniqueOrderERC(
            o.externalReferenceCode,
            seenOrderERCs
          ),
        }));
      }

      await this.persistence.updateSessionContext(sessionId, {
        orderDataList: normalized,
      });

      return await this.completeSyncStep(
        sessionId,
        S.GENERATE_ORDER_DATA,
        'SYNCHRONOUS',
        normalized.length,
        normalized.length
      );
    }

    try {
      this.validateConfig(config);
      await this.validateOptions(config, options);

      const { products, accounts } = await this.getProductsAndAccounts(
        config,
        session.context
      );

      const generatedOrders = await this.ctx.generation.generateData(
        'order',
        options.orderCount,
        config,
        {
          ...options,
          accounts,
          products,
          sessionId,
        }
      );

      // The model is given an example - "e.g. ORD-001" - and has been observed
      // copying it onto every order. Liferay then rejects the batch with
      // ConstraintViolationException, which names the constraint rather than
      // the duplicate. De-duplication was applied to the import path when that
      // was found; this is the path a generated run actually takes.
      const orderDataList = withUniqueOrderERCs(generatedOrders);

      await this.persistence.updateSessionContext(sessionId, {
        orderDataList,
        products,
        accounts,
      });

      this.logger.debug('Pre-selected dependencies for orders', {
        sessionId,
        products,
        accounts,
      });

      await completeGenerationStep(this, {
        sessionId,
        step: S.GENERATE_ORDER_DATA,
        delivered: orderDataList.length,
        requested: options.orderCount,
        noun: 'orders',
      });
    } catch (error) {
      const errorReferenceCode =
        resolveErrorReference(error) || createERC(ERC_PREFIX.ERROR);
      this.logger.error('Failed execution of generate-order-data step', {
        sessionId,
        correlationId: session.correlationId,
        errorReferenceCode,
        error: error.message,
      });
      await this.persistence.createBatch({
        erc: createERC(ERC_PREFIX.BATCH),
        sessionId,
        stepKey: S.GENERATE_ORDER_DATA,
        status: 'FAILED',
      });
      throw error;
    }
  }

  async _runOrderCreationStep(sessionId) {
    const session = await this.persistence.getSession(sessionId);
    const {
      config,
      options,
      orderDataList,
      warehouses: contextWarehouses,
    } = session.context;

    this.logger.info('Starting order creation step', {
      sessionId,
      correlationId: session.correlationId,
    });

    try {
      if (!orderDataList || orderDataList.length === 0) {
        return await this.completeSyncStep(
          sessionId,
          S.CREATE_ORDERS,
          'BYPASSED'
        );
      }

      // HARDENING: Resolve products, accounts, and SKUs robustly
      const { products, accounts } = await this.getProductsAndAccounts(
        config,
        session.context
      );

      const warehouses =
        contextWarehouses || session.context.warehouseDataList || [];

      // Read from options, not config: config describes the Liferay instance
      // this run targets, options describe what the operator asked for. Nothing
      // has ever put orderDistribution on config, so the split the operator set
      // was never applied and every order took the default status. See #696.
      if (options.orderDistribution) {
        const statuses = [];
        const statusMap = {
          open: 0,
          processing: 1,
          shipped: 2,
          completed: 10,
        };
        for (const [key, pct] of Object.entries(options.orderDistribution)) {
          const statusId = statusMap[key];
          if (statusId !== undefined) {
            const count = Math.round((pct / 100) * orderDataList.length);
            for (let i = 0; i < count; i++) {
              statuses.push(statusId);
            }
          }
        }

        // Adjust length to match exactly
        while (statuses.length < orderDataList.length) {
          statuses.push(10); // Default to completed
        }
        if (statuses.length > orderDataList.length) {
          statuses.length = orderDataList.length;
        }

        // Shuffle the array to distribute the statuses randomly
        for (let i = statuses.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [statuses[i], statuses[j]] = [statuses[j], statuses[i]];
        }

        // Apply to orderDataList
        for (let i = 0; i < orderDataList.length; i++) {
          orderDataList[i].orderStatus = statuses[i];
        }
      }

      const batchSize = Math.max(1, parseInt(config.batchSize, 10) || 1);
      const useBatch = batchSize > 1 && options.orderCount > 1;

      if (useBatch) {
        const chunks = [];
        for (let i = 0; i < orderDataList.length; i += batchSize) {
          chunks.push(orderDataList.slice(i, i + batchSize));
        }

        if (options.dryRun) {
          return await this.completeSyncStep(
            sessionId,
            S.CREATE_ORDERS,
            'SYNCHRONOUS',
            orderDataList.length,
            orderDataList.length
          );
        }

        for (let batchIndex = 0; batchIndex < chunks.length; batchIndex++) {
          const originalBatch = chunks[batchIndex];
          const batch = originalBatch.map((od) =>
            this.buildOrderPayload(
              config,
              od,
              accounts,
              products,
              warehouses,
              options
            )
          );

          await this.submitBatch(
            sessionId,
            S.CREATE_ORDERS,
            'orders',
            'generate',
            (erc) =>
              this.liferay.createOrdersBatch(config, batch, {
                externalReferenceCode: erc,
              }),
            batch.length
          );
        }
      } else {
        if (options.dryRun) {
          return await this.completeSyncStep(
            sessionId,
            S.CREATE_ORDERS,
            'SYNCHRONOUS',
            orderDataList.length,
            orderDataList.length
          );
        }
        await this.generateOrdersIndividually(
          sessionId,
          config,
          options,
          orderDataList,
          accounts,
          products
        );
      }
    } catch (error) {
      const errorReferenceCode =
        resolveErrorReference(error) || createERC(ERC_PREFIX.ERROR);
      this.logger.error('Failed execution of create-orders step', {
        sessionId,
        correlationId: session.correlationId,
        errorReferenceCode,
        error: error.message,
      });
      await this.persistence.createBatch({
        erc: createERC(ERC_PREFIX.BATCH),
        sessionId,
        stepKey: S.CREATE_ORDERS,
        status: 'FAILED',
      });
      throw error;
    }
  }

  validateConfig(config) {
    if (!config.catalogId) throw new Error('catalogId is required');
    if (!config.channelId) throw new Error('channelId is required');
    if (!config.currencyCode) throw new Error('currencyCode is required');
  }

  async validateOptions(config, options) {
    if (!options.orderCount || options.orderCount <= 0) {
      throw new Error('orderCount must be greater than 0');
    }
  }

  async createSingleOrder(config, payload) {
    try {
      const createdOrder = await this.liferay.createOrder(config, payload);
      return createdOrder;
    } catch (error) {
      const errorReferenceCode =
        resolveErrorReference(error) || createERC(ERC_PREFIX.ERROR);
      this.logger.error('Failed to create single order', {
        errorReferenceCode,
        error: error.message,
      });
      throw error;
    }
  }

  buildOrderPayload(
    config,
    orderData,
    accounts,
    products,
    _warehouses,
    options = {}
  ) {
    const account = this.pickAccount(
      orderData.accountId,
      accounts,
      orderData.accountExternalReferenceCode
    );
    const orderStatus = this.normalizeOrderStatus(orderData.orderStatus);

    const orderItems = [];
    const itemCount =
      orderData.items && orderData.items.length > 0
        ? orderData.items.length
        : Math.floor(Math.random() * 3) + 1;

    // `p.skus` alone is the base SKU, which Liferay does not create for a
    // product with SKU-contributing options - so every order item named a SKU
    // that did not exist and the run died at create-orders (#747).
    //
    // The run's mode goes with it, because the product cannot express it: on a
    // `generateSkuVariants: false` run the model still returns `skuVariants`
    // and SKU-contributing options while Liferay created the base SKU alone,
    // and reading the product by itself would offer orders the variants
    // instead - the same failure, inverted (#810).
    const allPurchasableSkus = orderableSkus(products, {
      logger: this.logger,
      variants: options.generateSkuVariants !== false,
    });

    this.logger.debug(
      `Found ${allPurchasableSkus.length} purchasable SKUs across ${products.length} products.`,
      { sessionId: config.sessionId }
    );

    if (allPurchasableSkus.length === 0) {
      this.logger.error('No purchasable SKUs found. Cannot create orders.', {
        productCount: products.length,
        firstProduct: products[0]
          ? {
              cProductId: products[0].cProductId,
              status: products[0].productStatus,
              skuCount: products[0].skus?.length,
            }
          : 'none',
      });
      throw new Error(
        'No products with purchasable SKUs found. Ensure products are published and have SKUs.'
      );
    }

    for (let i = 0; i < itemCount; i++) {
      const orderDataItem =
        orderData.items && orderData.items.length > 0
          ? orderData.items[i]
          : null;

      const sku = orderDataItem
        ? allPurchasableSkus.find(
            (s) =>
              s.sku === orderDataItem.sku ||
              s.externalReferenceCode === orderDataItem.sku ||
              s.sku === orderDataItem.skuExternalReferenceCode ||
              s.externalReferenceCode === orderDataItem.skuExternalReferenceCode
          ) || allPurchasableSkus[i % allPurchasableSkus.length]
        : allPurchasableSkus[i % allPurchasableSkus.length];

      orderItems.push({
        sku: sku.sku,
        skuExternalReferenceCode: sku.sku || sku.externalReferenceCode,
        quantity: orderDataItem?.quantity || Math.floor(Math.random() * 3) + 1,
        unitPrice:
          sku.price || orderDataItem?.price || orderDataItem?.unitPrice,
      });
    }

    return {
      accountId: parseInt(account.id, 10),
      accountExternalReferenceCode: account.externalReferenceCode,
      channelId: parseInt(config.channelId, 10),
      currencyCode: config.currencyCode,
      orderDate: orderData.orderDate || isoNow(),
      orderStatus: parseInt(orderStatus, 10),
      externalReferenceCode:
        orderData.externalReferenceCode || createERC(ERC_PREFIX.ORDER),
      orderItems: orderItems,
    };
  }

  async generateOrdersIndividually(
    sessionId,
    config,
    options,
    orderDataList,
    accounts,
    products
  ) {
    const batchId = `orders-individual-${Date.now()}`;
    const batchERC = createERC(ERC_PREFIX.ORDER_BATCH);

    this.progress.batchStarted({
      sessionId,
      batchId,
      batchERC,
      entityType: 'orders',
      totalItems: orderDataList.length,
      operation: 'generate',
      correlationId: config.correlationId,
    });

    const created = [];
    const errors = [];

    for (let i = 0; i < orderDataList.length; i++) {
      try {
        const payload = this.buildOrderPayload(
          config,
          orderDataList[i],
          accounts,
          products,
          options.warehouses,
          options
        );
        const createdOrder = await this.createSingleOrder(config, payload);
        created.push(createdOrder);

        this.progress.batchProgress({
          sessionId,
          batchId,
          batchERC,
          entityType: 'orders',
          completedCount: i + 1,
          totalItems: orderDataList.length,
          operation: 'generate',
          correlationId: config.correlationId,
        });
      } catch (e) {
        errors.push({ index: i, error: e.message });
      }
    }

    this.progress.batchCompleted({
      sessionId,
      batchId,
      batchERC,
      entityType: 'orders',
      successCount: created.length,
      failureCount: errors.length,
      errors: errors,
      operation: 'generate',
      correlationId: config.correlationId,
    });

    await this.completeSyncStep(
      sessionId,
      S.CREATE_ORDERS,
      'SYNCHRONOUS',
      created.length,
      orderDataList.length
    );

    return {
      orders: created,
      created: created.length,
      errors,
      success: errors.length === 0,
    };
  }

  pickAccount(requestedId, accounts, requestedERC) {
    if (requestedERC) {
      const found = accounts.find(
        (a) => a.externalReferenceCode === requestedERC
      );
      if (found) return found;
    }
    if (requestedId) {
      const found = accounts.find((a) => String(a.id) === String(requestedId));
      if (found) return found;
    }
    if (accounts.length === 0)
      throw new Error('No accounts found to pick from.');
    // Said out loud because a random pick spreads orders over every account,
    // which is what the live check for #1474 measures: it should come from the
    // model's choices, and this is how a run shows that it did.
    this.logger?.warn(
      'Order account not among those offered; picked one at random',
      {
        requestedERC,
        requestedId,
      }
    );
    return accounts[Math.floor(Math.random() * accounts.length)];
  }

  normalizeOrderStatus(s) {
    if (typeof s === 'number') return s;
    const m = {
      open: 0,
      pending: 0,
      'in-progress': 1,
      processing: 1,
      shipped: 2,
      delivered: 10,
      completed: 10,
      cancelled: 15,
      canceled: 15,
    };
    return m[(s || '').toLowerCase()] ?? 0;
  }

  async getProductsAndAccounts(config, context = {}) {
    let products = [];
    let accounts;
    let attempts = 0;
    const maxAttempts = 5;

    while (attempts < maxAttempts && products.length === 0) {
      if (attempts > 0) {
        this.logger.debug(
          `Retry ${attempts}/${maxAttempts} fetching products for orders...`,
          { sessionId: config.sessionId }
        );
        const retryDelayMs = 5000;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }

      try {
        // A. Fetch all products from Catalog REST API
        const productsRes = await this.liferay.getProducts(config, {
          catalogId: config.catalogId,
          pageSize: 200,
        });
        const fetchedProducts = productsRes.items || [];

        // B. Fetch all SKUs globally from Liferay Catalog REST API synchronously
        let allSkus = [];
        try {
          const res = await this.liferay.rest._get(
            config,
            '/o/headless-commerce-admin-catalog/v1.0/skus',
            'get-skus-bulk',
            'Get SKUs Bulk',
            { params: { pageSize: 250 } }
          );
          // Standardize response items
          allSkus = res?.items || (Array.isArray(res) ? res : []);
        } catch (err) {
          this.logger.warn(`Failed to fetch SKUs globally: ${err.message}`);
        }

        // C. Group SKUs by Product Name in memory to bypass ID mismatch (Catalog Entry ID vs Product Entity ID)
        const skusByProductName = new Map();
        for (const s of allSkus) {
          const pName =
            s.productName?.en_US || s.productName?.['en_US'] || s.productName;
          if (pName) {
            const normalizedName = String(pName).trim().toLowerCase();
            if (!skusByProductName.has(normalizedName)) {
              skusByProductName.set(normalizedName, []);
            }
            skusByProductName.get(normalizedName).push({
              sku: s.sku,
              purchasable: s.purchasable,
              price: s.price,
              externalReferenceCode: s.externalReferenceCode,
            });
          }
        }

        // D. Combine products with their grouped SKUs using Product Name
        products = fetchedProducts.map((p) => {
          const pName = p.name?.en_US || p.name?.['en_US'] || p.name;
          const normalizedName = String(pName || '')
            .trim()
            .toLowerCase();
          return {
            ...p,
            skus: skusByProductName.get(normalizedName) || [],
          };
        });
      } catch (err) {
        this.logger.warn(
          `Failed during SQL-REST products/SKUs resolution: ${err.message}`
        );
      }

      attempts++;
    }

    // FALLBACK: If Liferay API returns 0 or incomplete SKUs (indexing delay),
    // use the productDataList from context which contains resolved IDs.
    if (context.productDataList && context.productDataList.length > 0) {
      const contextProducts = context.productDataList;

      // Create a map of existing products by ERC for easy lookup
      const existingMap = new Map(
        products.map((p) => [p.externalReferenceCode, p])
      );

      for (const cp of contextProducts) {
        // `cp.skus || cp.skuVariants` took the base SKU whenever there was
        // one, because a non-empty array short-circuits the ||. Liferay does
        // not create a base SKU for a product with SKU-contributing options,
        // so that injected a name nothing would resolve - and it landed on a
        // product object carrying none of the option data, so the orderable
        // filter downstream could not tell it should go. Orders then named
        // SKU-ELE-037 and the run died at create-orders with
        // CPInstanceSkuException (#747 fixed the pool; this poisoned it
        // upstream).
        //
        // The run's mode has to travel with the product here as well: this list
        // is the generator's own data, which carries `skuVariants` and
        // SKU-contributing options whether or not the run created variants, so
        // a `generateSkuVariants: false` run merged in variants that exist
        // nowhere and hid the base SKU that does (#810).
        const fallbackSkus = orderableSkus([cp], {
          logger: this.logger,
          variants: context.options?.generateSkuVariants !== false,
        });

        if (existingMap.has(cp.externalReferenceCode)) {
          const ep = existingMap.get(cp.externalReferenceCode);

          // If the Liferay version is missing SKUs but context has them, merge
          if ((!ep.skus || ep.skus.length === 0) && fallbackSkus.length > 0) {
            this.logger.debug(
              `Merging SKUs for product ${cp.externalReferenceCode} from context.`
            );
            ep.skus = fallbackSkus;
          }
        } else {
          // Add products that Liferay missed entirely (not yet in index)
          this.logger.debug(
            `Injecting product ${cp.externalReferenceCode} from context (missing in API).`
          );
          // Standardize sku property before injecting
          const cpWithSkus = { ...cp, skus: fallbackSkus };
          products.push(cpWithSkus);
        }
      }
    }

    // FINAL CHECK: If we still have 0 SKUs, log a warning with the total products found
    const allPurchasableSkusCheck = products.flatMap((p) =>
      (p.skus || []).filter((s) => s.sku || s.externalReferenceCode)
    );

    if (allPurchasableSkusCheck.length === 0 && products.length > 0) {
      this.logger.warn(
        `Discovery yielded ${products.length} products but 0 SKUs. Check if create-skus step succeeded.`
      );
    }
    if (
      context.accountsToCreate &&
      context.accountsToCreate.length > 0 &&
      context.accountsToCreate.every((a) => a.id)
    ) {
      accounts = context.accountsToCreate;
      this.logger.debug(
        `Using ${accounts.length} newly created accounts for orders.`
      );
    } else {
      this.logger.debug(
        'Fetching existing accounts from Liferay for order assignment...'
      );
      // getAccounts is (config, options) - the second parameter is an options
      // object, not an OData filter string, and there is no third parameter.
      // Passing `null` here threw: a `= {}` default only applies to
      // `undefined`, so null reached the destructure. The field list passed
      // positionally as a third argument was discarded entirely, which left
      // `fields` on its default of 'id,externalReferenceCode,name' - with no
      // `type`, the field eligibleOrderAccounts filters on below.
      //
      // No channel filter is requested, and that part of #610 stands: accounts
      // are not channel-scoped on this endpoint - membership is a separate
      // ChannelAccount resource - so do not reinstate one.
      const accountsRes = await this.liferay.getAccounts(config, {
        fields: 'id,externalReferenceCode,name,type',
      });
      const existing = accountsRes.items || [];
      // Whose accounts, as well as what kind. Opt-in, so a run that does not
      // ask draws from everything on the instance exactly as it always has
      // (#824 §3).
      const selectionScope = context.options?.aicaOwnedEntitiesOnly
        ? AICA_OWNED
        : EVERYTHING_INCLUDING_DATA_AICA_DID_NOT_CREATE;

      accounts = eligibleOrderAccounts(
        existing,
        context.options?.orderAccountType,
        selectionScope
      );

      this.logger.debug(
        `Found ${existing.length} existing accounts, ${accounts.length} eligible for orders.`,
        {
          requestedAccountType: context.options?.orderAccountType || ANY,
          ownershipScope: selectionScope.id,
        }
      );

      if (accounts.length === 0) {
        const err = new Error(
          noEligibleAccountsMessage(
            context.options?.orderAccountType,
            existing,
            selectionScope
          )
        );
        err.statusCode = 400;
        throw err;
      }
    }

    return { products, accounts };
  }

  async handleBatchCallback(sessionId, batchERC) {
    this.logger.debug(
      `Batch callback received for order generation session ${sessionId}`,
      { batchERC }
    );
    return true;
  }
}

module.exports = OrderGenerator;
