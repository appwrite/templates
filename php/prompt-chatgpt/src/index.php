<?php

require_once(__DIR__ . '/../vendor/autoload.php');
require_once(__DIR__ . '/utils.php');

return function ($context) {
    throw_if_missing($_ENV, ['OPENAI_API_KEY']);

    if ($context->req->method === 'GET') {
        return $context->res->text(get_static_file('index.html'), 200, [
            'Content-Type' => 'text/html; charset=utf-8',
        ]);
    }

    try {
        throw_if_missing($context->req->bodyJson, ['prompt']);
    } catch (Exception $e) {
        return $context->res->json(['ok' => false, 'error' => $e->getMessage()], 400);
    }

    $openai = OpenAI::client($_ENV['OPENAI_API_KEY']);

    try {
        $response = $openai->chat()->create([
            'model' => 'gpt-5.6-terra',
            'max_completion_tokens' => (int) ($_ENV['OPENAI_MAX_TOKENS'] ?? $_ENV['MAX_TOKENS'] ?? 0) ?: 512,
            'messages' => [
                ['role' => 'user', 'content' => $context->req->bodyJson['prompt']]
            ],
        ]);

        $completion = $response['choices'][0]['message']['content'];
        return $context->res->json(['ok' => true, 'completion' => $completion], 200);
    } catch (Exception $e) {
        return $context->res->json(['ok' => false, 'error' => 'Failed to query model.'], 500);
    }
};
