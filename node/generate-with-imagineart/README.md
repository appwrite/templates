# 🤖 Node.js Generate with ImagineArt Function

Generate images from a text prompt using the ImagineArt API (`imagineart-2.0` model).

## 🧰 Usage

### GET /

HTML form for interacting with the function.

### POST /

Generate an image from a prompt. Generation is asynchronous on ImagineArt's side, so the function submits the request and polls until the image is ready before responding.

**Parameters**

| Name         | Description                                                                 | Location | Type               | Sample Value                                    |
| ------------ | --------------------------------------------------------------------------- | -------- | ------------------ | ----------------------------------------------- |
| Content-Type | The content type of the request body                                        | Header   | `application/json` | N/A                                             |
| prompt       | Text to prompt the model                                                    | Body     | String             | `city nightscape neon cyberpunk photorealistic` |
| aspectRatio  | Optional. One of `1:1`, `9:16`, `16:9`, `4:3`, `3:4`, `2:3`, `3:2`, `21:9`, `4:5`, `5:4` | Body | String | `16:9`                                          |

Sample `200` Response:

Response when the image has been generated. `src` is a signed URL, so download the image if you want to keep it.

```json
{
  "ok": true,
  "src": "https://example.com/signed/generated-image.png"
}
```

Sample `400` Response:

Response when the request body is missing a prompt, or `aspectRatio` is not a supported value.

```json
{
  "ok": false,
  "error": "Missing required field `prompt`"
}
```

Sample `500` Response:

Response when the generation fails or times out.

```json
{
  "ok": false,
  "error": "Failed to generate image"
}
```

## ⚙️ Configuration

| Setting           | Value         |
| ----------------- | ------------- |
| Runtime           | Node (18.0)   |
| Entrypoint        | `src/main.js` |
| Build Commands    | `npm install` |
| Permissions       | `any`         |
| Timeout (Seconds) | 900           |

The timeout is set high because the function polls ImagineArt until the generation finishes, which can take a few minutes.

## 🔒 Environment Variables

### IMAGINE_API_KEY

API key used to authenticate with the ImagineArt API. This is a paid service and you will be charged for each generation. You can create a key in the ImagineArt API platform.

| Question      | Answer                                |
| ------------- | ------------------------------------- |
| Required      | Yes                                   |
| Sample Value  | `sk-...`                              |
| Documentation | [ImagineArt API docs](https://docs.imagine.art/api/generations) |
