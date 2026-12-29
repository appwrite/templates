import { randomUUID } from 'crypto';
import { WaffoPancake } from '@waffo/pancake-ts';

class WaffoService {
  constructor() {
    // The API key's environment decides whether API calls use test or
    // production data, so there is no environment to pass here.
    this.client = new WaffoPancake({
      merchantId: process.env.WAFFO_MERCHANT_ID,
      privateKey: process.env.WAFFO_PRIVATE_KEY,
    });

    // A webhook endpoint belongs to one environment, and its deliveries must be
    // verified with that environment's key. Without an environment the SDK
    // accepts either key, so a test event could reach a production function.
    this.environment = process.env.WAFFO_ENVIRONMENT || 'test';
    if (!['test', 'prod'].includes(this.environment)) {
      throw new Error(
        `WAFFO_ENVIRONMENT must be test or prod, not ${this.environment}.`
      );
    }
  }

  async createSubscription(context, userId, userEmail, verifyUrl, successUrl) {
    try {
      // Waffo returns the customer to the success URL as it is, without an
      // order ID. The function stores its own reference on the subscription
      // and adds it to the /success URL, so /success can find it again.
      const reference = randomUUID();
      let returnUrl = successUrl;
      if (verifyUrl) {
        const url = new URL(verifyUrl);
        url.searchParams.set('ref', reference);
        returnUrl = url.toString();
      }

      return await this.client.checkout.authenticated.create({
        productId: process.env.WAFFO_PRODUCT_ID,
        currency: process.env.WAFFO_CURRENCY || 'USD',
        // Ties the subscription to the Appwrite user, whatever email they
        // enter. Waffo also uses it to stop the same user taking a trial twice.
        buyerIdentity: userId,
        // Only prefill an address the user entered.
        buyerEmail: userEmail,
        successUrl: returnUrl,
        metadata: {
          user_id: userId,
          success_url: successUrl,
        },
        orderMerchantExternalId: reference,
      });
    } catch (err) {
      context.error(err);
      return null;
    }
  }

  /**
   * Finds the subscription of a checkout by the reference the function stored
   * on it
   * @param {string} reference
   * @returns {Promise<string | null>} The subscription's order ID, or null if
   * nothing was paid
   */
  async getOrderIdByReference(reference) {
    const { payments } = await this.query(
      `query ($ref: String!) {
        payments(filter: { orderMerchantExternalId: { eq: $ref } }, limit: 1) {
          orderId
        }
      }`,
      { ref: reference }
    );
    return payments[0]?.orderId ?? null;
  }

  /**
   * Fetches a subscription from Waffo, so neither the webhook payload nor the
   * redirect query string has to be trusted
   * @param {string} orderId
   */
  async getSubscription(orderId) {
    const { subscriptionOrder } = await this.query(
      `query ($id: String!) {
        subscriptionOrder(id: $id) {
          id
          status
          metadata
        }
      }`,
      { id: orderId }
    );
    if (!subscriptionOrder) {
      throw new Error(`Subscription ${orderId} not found.`);
    }

    return {
      ...subscriptionOrder,
      metadata: parseMetadata(subscriptionOrder.metadata),
    };
  }

  /**
   * The SDK returns GraphQL errors instead of throwing them, so this throws
   * them to keep a failed lookup from looking like a missing subscription.
   * @param {string} query
   * @param {Record<string, unknown>} variables
   */
  async query(query, variables) {
    const { data, errors } = await this.client.graphql.query({
      query,
      variables,
    });
    if (errors?.length) {
      throw new Error(errors.map((err) => err.message).join(' '));
    }
    return data;
  }

  /**
   * Verifies the RSA signature of a Waffo webhook. The SDK includes Waffo's
   * public keys, so there is no webhook secret to configure.
   * @param {*} context
   * @returns {*} The verified event, or null if verification failed
   */
  validateWebhook(context) {
    try {
      const event = this.client.webhooks.verify(
        context.req.bodyText,
        context.req.headers['x-waffo-signature'],
        { environment: this.environment }
      );

      context.log('Webhook signature is valid.');
      return event;
    } catch (err) {
      context.error(err);
      return null;
    }
  }
}

/**
 * GraphQL returns metadata as a JSON string, unlike the REST API and webhooks
 * @param {string | Record<string, string> | null} metadata
 * @returns {Record<string, string>}
 */
function parseMetadata(metadata) {
  if (typeof metadata === 'string') return JSON.parse(metadata);
  return metadata ?? {};
}

export default WaffoService;
