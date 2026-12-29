# 💳 Node.js Subscriptions with Waffo Function

Receive recurring payments with Waffo Pancake and grant subscribers extra permissions.

## 🧰 Usage

### `GET /`

Serves a demo page where a user can register, subscribe and see their subscription status.

### `POST /subscribe`

This endpoint creates a [Waffo checkout session](https://docs.waffo.ai/guides/checkout-session) for the subscription product in `WAFFO_PRODUCT_ID`. The function takes the user ID from the request headers and passes it as the checkout's buyer identity. The subscription stays tied to the Appwrite user whatever email they enter, and the user can't take a trial twice by changing it. The function also stores the user ID in the checkout metadata. If the user ID is missing or Waffo can't create the checkout, the function redirects to the failure URL.

**Parameters**

| Name               | Description                                                                                                                                                                                                                                 | Location | Type               | Sample Value                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------ | --------------------------------- |
| x-appwrite-user-id | User ID from Appwrite.                                                                                                                                                                                                                      | Header   | String             | 642...7cd                         |
| Content-Type       | The content type of the request body                                                                                                                                                                                                        | Header   | `application/json` | N/A                               |
| successUrl         | The URL to return to after checkout. Defaults to the function domain when the request comes through it. Through the Appwrite API the function can't see its domain, so pass it.                                                             | Body     | String             | https://example.com/success       |
| verifyUrl          | Optional. This function's `/success` URL. Waffo returns the user there to verify the subscription, then the function redirects to `successUrl`. Without it, the user returns straight to `successUrl` and only the webhook gives the label. | Body     | String             | https://<function-domain>/success |
| failureUrl         | The URL to redirect to if the function can't create the checkout. Defaults like `successUrl`. Waffo has no cancel redirect, so a user who leaves the checkout isn't sent back.                                                              | Body     | String             | https://example.com/failure       |
| email              | Optional. Prefills the customer's email address in the checkout. The customer can't change a prefilled address.                                                                                                                             | Body     | String             | jane@example.com                  |

Waffo returns the user to `verifyUrl` if it's set, otherwise to `successUrl`. That URL must be an absolute `https://` URL. Waffo creates the checkout with any other URL, then rejects the payment with a generic error.

**Response**

Sample `303` Response:

The response is a redirect to the Waffo checkout URL, or to the failure URL if an error occurs.

```text
Location: https://pancake.waffo.ai/store/my-store/checkout/cs_3f2b9c1e-7a4d-4e8b-9c21-5d6f0a1b2c3d#token=eyJ...
```

```text
Location: https://example.com/failure
```

### `GET /success`

Waffo redirects the user here when they click **Done** on its payment success page, if the checkout request set `verifyUrl`. Waffo doesn't add a subscription ID to the URL, so the subscribe endpoint adds its own `ref` and stores the same value on the subscription. This endpoint finds the subscription by `ref` in Waffo. If the subscription gives access, it adds the `subscriber` label, then redirects to the `successUrl` given to the subscribe endpoint.

The webhook and this endpoint both give the label, so either one works if the other fails. The redirect can arrive before the subscription is active, so this endpoint doesn't remove the label for a status without access. That's left to the webhook.

### `POST /webhook`

This endpoint receives Waffo webhooks and handles every `subscription.*` event. It verifies the RSA signature in the `x-waffo-signature` header with Waffo's public key for `WAFFO_ENVIRONMENT`. The SDK includes the keys, so there's no webhook secret to configure. If the verification fails, the function responds with `401`. It doesn't trust the webhook payload. It fetches the subscription from Waffo and adds or removes the `subscriber` label based on its current status.

Webhooks can arrive late, twice or out of order. For each one, the function looks up the subscription's current status in Waffo and applies it, whatever the event type, so a delayed event can't give access back after a cancellation:

| Subscription status                           | Effect                                       |
| --------------------------------------------- | -------------------------------------------- |
| `active`, `trialing`, `canceling`, `past_due` | Adds the `subscriber` label to the user      |
| `pending`, `canceled`, `closed`, `expired`    | Removes the `subscriber` label from the user |

`canceling` means the customer has canceled but keeps access until the paid period ends. `past_due` is the grace period after a failed renewal. Waffo cancels the subscription if the next renewal fails too. Waffo sends no event when a fixed-term subscription expires, so the label stays until another event arrives for it. See [Subscriptions](https://docs.waffo.ai/features/subscriptions) for the full lifecycle.

A webhook and the `/success` redirect, or two webhooks, can run at the same time. After each label update, the function looks the subscription up again and applies the newer status if it changed in the meantime, so an overlapping run can't leave the label out of date.

**Parameters**

| Name              | Description                 | Location | Type   | Sample Value                                                   |
| ----------------- | --------------------------- | -------- | ------ | -------------------------------------------------------------- |
| None              | Webhook payload from Waffo. | Body     | Object | [See Waffo docs](https://docs.waffo.ai/api-reference/webhooks) |
| x-waffo-signature | Signature from Waffo.       | Header   | String | `t=1767000000000,v1=...`                                       |

**Response**

Sample `200` Response:

On a `subscription.*` event, the function adds the `subscriber` label to the user or removes it. It also responds with `200` to other events, to a subscription with no `user_id` in its metadata and to one whose Appwrite user no longer exists, and does nothing with them. Waffo retries any other response.

```json
{ "success": true }
```

Sample `401` Response:

```json
{ "success": false }
```

## ⚙️ Configuration

| Setting           | Value                       |
| ----------------- | --------------------------- |
| Runtime           | Node (22)                   |
| Entrypoint        | `src/main.js`               |
| Build Commands    | `npm install`               |
| Permissions       | `any`                       |
| Timeout (Seconds) | 15                          |
| Scopes            | `users.read`, `users.write` |

> `successUrl`, `failureUrl` and `verifyUrl` come from the caller, and Waffo and `/success` redirect the user to them. Before going live, check them against your own domains in `POST /subscribe`, so nobody can use the function to redirect people to other sites.

> If using a demo web app to subscribe, make sure to add your function domain as a web platform to your Appwrite project. Doing this fixes CORS errors and allows proper functionality.

> After deploying, open your store in the Waffo dashboard, go to **Settings > Webhooks** and add `https://<function-domain>/webhook` for the environment in `WAFFO_ENVIRONMENT`. Waffo selects every event by default, so untick all but the `subscription.*` events. Waffo only delivers live mode webhooks once it has reviewed your store.

## 🔒 Environment Variables

### WAFFO_MERCHANT_ID

Your Waffo merchant ID, from **API & Development** in the Waffo dashboard. It's not the store ID.

| Question      | Answer                                                                      |
| ------------- | --------------------------------------------------------------------------- |
| Required      | Yes                                                                         |
| Sample Value  | `MER_2aUy...`                                                               |
| Documentation | [Waffo: Authentication](https://docs.waffo.ai/api-reference/authentication) |

### WAFFO_PRIVATE_KEY

Private key of a Waffo API key. The function signs its Waffo API requests with it. Create the API key under **API & Development > API Keys** and paste the contents of the private key file it downloads. Each API key belongs to test or production, so create it in the environment set in `WAFFO_ENVIRONMENT`.

| Question      | Answer                                                                      |
| ------------- | --------------------------------------------------------------------------- |
| Required      | Yes                                                                         |
| Sample Value  | `-----BEGIN RSA PRIVATE KEY-----...`                                        |
| Documentation | [Waffo: Authentication](https://docs.waffo.ai/api-reference/authentication) |

### WAFFO_PRODUCT_ID

ID of the subscription product to sell.

| Question      | Answer                                                               |
| ------------- | -------------------------------------------------------------------- |
| Required      | Yes                                                                  |
| Sample Value  | `PROD_4cWA...`                                                       |
| Documentation | [Waffo: Subscriptions](https://docs.waffo.ai/features/subscriptions) |

### WAFFO_CURRENCY

Currency to charge in, as an ISO 4217 code. Defaults to `USD`. The product needs a price in this currency.

| Question     | Answer |
| ------------ | ------ |
| Required     | No     |
| Sample Value | `USD`  |

### WAFFO_ENVIRONMENT

Waffo environment of the API key and the webhook endpoint, either `test` or `prod`. Defaults to `test`. The function verifies webhooks with this environment's key only, so it rejects events from the other environment.

| Question      | Answer                                                       |
| ------------- | ------------------------------------------------------------ |
| Required      | No                                                           |
| Sample Value  | `test`                                                       |
| Documentation | [Waffo: Test mode](https://docs.waffo.ai/features/test-mode) |
