<?php

declare(strict_types=1);

namespace Doska\Mcp;

use Doska\Shared\RequestMeta;
use Doska\Shared\Version;

/**
 * Stateless MCP endpoint. One JSON-RPC POST, answered with application/json.
 * There is no session id and no SSE stream. Each package checks that the
 * client is local, then turns the result into its own response.
 */
final class McpEndpoint
{
    /**
     * @param string $hint Extra sentence for the initialize instructions
     *
     * @return array{status: int, body: array<string, mixed>|null}
     */
    public static function handle(ToolRunner $tools, RequestMeta $request, string $hint = ''): array
    {
        if (!$request->hostAllowed()) {
            return self::failure(null, -32001, 'Doska refuses this host.', 403);
        }
        if ($request->crossSite()) {
            return self::failure(null, -32001, 'Doska refuses requests from another site.', 403);
        }
        if ('POST' !== strtoupper($request->method)) {
            return self::failure(null, -32600, 'Doska MCP is stateless HTTP. POST one JSON-RPC request. There is no session and no SSE stream.', 405);
        }
        if (!$request->json()) {
            return self::failure(null, -32600, 'Doska MCP expects Content-Type: application/json.', 415);
        }
        $accept = $request->accept;
        if ('' !== $accept && !str_contains($accept, 'application/json') && !str_contains($accept, '*/*')) {
            return self::failure(null, -32600, 'Doska MCP is stateless HTTP and answers with application/json. There is no session and no SSE stream.', 406);
        }

        try {
            $payload = json_decode($request->body, true, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return self::failure(null, -32700, 'Parse error.', 400);
        }
        if (!is_array($payload) || array_is_list($payload)) {
            return self::failure(null, -32600, 'Doska MCP accepts one JSON-RPC object per request.', 400);
        }

        $method = $payload['method'] ?? null;
        if (!is_string($method) || '' === $method) {
            return self::failure(self::id($payload['id'] ?? null), -32600, 'Invalid request.', 400);
        }
        if (!array_key_exists('id', $payload)) {
            if (str_starts_with($method, 'notifications/')) {
                return ['status' => 202, 'body' => null];
            }

            return self::failure(null, -32600, 'Invalid request.', 400);
        }

        $id = self::id($payload['id']);
        if ('initialize' === $method) {
            return self::success($id, [
                'protocolVersion' => '2025-03-26',
                'capabilities' => ['tools' => ['listChanged' => false]],
                'serverInfo' => ['name' => 'doska', 'version' => Version::VERSION],
                'instructions' => 'List pending notes with doska_get_pending, acknowledge one, open its file and line, '
                    .'edit, then resolve with a one-line summary. '
                    .('' !== $hint ? $hint.' ' : '')
                    .'This endpoint is stateless HTTP: do not open a session.',
            ]);
        }
        if ('ping' === $method) {
            return self::success($id, new \stdClass());
        }
        if ('tools/list' === $method) {
            return self::success($id, ['tools' => $tools->definitions()]);
        }
        if ('tools/call' === $method) {
            $params = $payload['params'] ?? [];
            if (!is_array($params) || (array_is_list($params) && [] !== $params)) {
                return self::failure($id, -32602, 'Invalid params.', 200);
            }

            return self::success($id, $tools->call($params));
        }

        return self::failure(
            $id,
            -32601,
            'Method not found: '.$method.'. Doska MCP is stateless and implements initialize, tools/list, and tools/call.',
            200,
        );
    }

    /**
     * @param array<string, mixed>|object $result
     *
     * @return array{status: int, body: array<string, mixed>}
     */
    private static function success(string|int|float|null $id, array|object $result): array
    {
        return ['status' => 200, 'body' => ['jsonrpc' => '2.0', 'id' => $id, 'result' => $result]];
    }

    /**
     * @return array{status: int, body: array<string, mixed>}
     */
    private static function failure(string|int|float|null $id, int $code, string $message, int $status): array
    {
        return [
            'status' => $status,
            'body' => [
                'jsonrpc' => '2.0',
                'id' => $id,
                'error' => ['code' => $code, 'message' => $message],
            ],
        ];
    }

    private static function id(mixed $id): string|int|float|null
    {
        return is_string($id) || is_int($id) || is_float($id) ? $id : null;
    }
}
