import AppwriteService from './appwrite.js';
import { getStaticFile, interpolate, throwIfMissing } from './utils.js';
import WaffoService from './waffo.js';

export default async (context) => {
  const { req, res, log, error } = context;

  throwIfMissing(process.env, [
    'WAFFO_MERCHANT_ID',
    'WAFFO_PRIVATE_KEY',
    'WAFFO_PRODUCT_ID',
  ]);

  const databaseId = process.env.APPWRITE_DATABASE_ID || 'orders';
  const tableId = process.env.APPWRITE_TABLE_ID || 'orders';

  const appwrite = new AppwriteService(req.headers['x-appwrite-key']);
  const waffo = new WaffoService();

  /**
   * Stores the order if Waffo reports it as completed and it bought this
   * function's product. Both the webhook and the /success redirect call this,
   * so the order is stored even if one of them never arrives.
   * @param {string} orderId
   */
  async function fulfillOrder(orderId) {
    const order = await waffo.getOrder(orderId);

    if (order.status !== 'completed') {
      log(`Order ${order.id} is ${order.status}, not fulfilling.`);
      return order;
    }

    // Waffo sends order.completed for every one-time product in the store, so
    // only fulfill orders that bought this product.
    const productId = process.env.WAFFO_PRODUCT_ID;
    if (order.onetimeProduct?.id !== productId) {
      log(`Order ${order.id} isn't for product ${productId}, not fulfilling.`);
      return order;
    }

    const orderUserId = order.metadata.user_id;

    if (!orderUserId) {
      error(`Order ${order.id} has no user_id in its metadata.`);
      return order;
    }

    await appwrite.setup(databaseId, tableId);

    const created = await appwrite.createOrder(
      databaseId,
      tableId,
      orderUserId,
      order.id
    );
    log(
      created
        ? `Created order row for user ${orderUserId} with Waffo order ID ${order.id}.`
        : `Order ${order.id} was already stored.`
    );
    return order;
  }

  if (req.method === 'GET' && req.path === '/success') {
    let successUrl = '/';

    try {
      // The checkout endpoint added ref to this URL. There's no order to find
      // until the customer has paid.
      if (req.query.ref) {
        const orderId = await waffo.getOrderIdByReference(req.query.ref);
        if (orderId) {
          const order = await fulfillOrder(orderId);
          successUrl = order.metadata.success_url || successUrl;
        }
      }
    } catch (err) {
      // The webhook still fulfills the order, so send the user on regardless.
      error(err);
    }

    return res.redirect(successUrl, 303);
  }

  if (req.method === 'GET') {
    const html = interpolate(getStaticFile('index.html'), {
      APPWRITE_FUNCTION_API_ENDPOINT:
        process.env.APPWRITE_FUNCTION_API_ENDPOINT,
      APPWRITE_FUNCTION_PROJECT_ID: process.env.APPWRITE_FUNCTION_PROJECT_ID,
      APPWRITE_FUNCTION_ID: process.env.APPWRITE_FUNCTION_ID,
      APPWRITE_DATABASE_ID: databaseId,
      APPWRITE_TABLE_ID: tableId,
    });

    return res.text(html, 200, { 'Content-Type': 'text/html; charset=utf-8' });
  }

  switch (req.path) {
    case '/checkout':
      const body = req.bodyJson;
      const fallbackUrl = req.scheme + '://' + req.headers['host'] + '/';
      const successUrl = body.successUrl ?? fallbackUrl;
      const failureUrl = body.failureUrl ?? fallbackUrl;

      const userId = req.headers['x-appwrite-user-id'];

      if (!userId) {
        error('User ID not found in request.');
        return res.redirect(failureUrl, 303);
      }

      // verifyUrl is this function's /success route, which verifies the
      // payment and then redirects to successUrl. Called through the Appwrite
      // API, the function can't tell its own domain, so the caller passes it.
      // Without it, the user returns straight to successUrl and the webhook
      // stores the order.
      const checkout = await waffo.createCheckout(
        context,
        userId,
        body.email,
        body.verifyUrl,
        successUrl
      );
      if (!checkout?.checkoutUrl) {
        error('Failed to create Waffo checkout.');
        return res.redirect(failureUrl, 303);
      }

      log(`Created Waffo checkout ${checkout.sessionId} for user ${userId}.`);
      return res.redirect(checkout.checkoutUrl, 303);

    case '/webhook':
      const event = waffo.validateWebhook(context);
      if (!event) {
        return res.json({ success: false }, 401);
      }

      if (event.eventType !== 'order.completed') {
        log(`Ignored Waffo event ${event.eventType}.`);
        return res.json({ success: true });
      }

      // Look the order up instead of trusting the event payload.
      await fulfillOrder(event.data.orderId);
      return res.json({ success: true });

    default:
      return res.text('Not Found', 404);
  }
};
