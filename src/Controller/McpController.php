<?php

declare(strict_types=1);

namespace Doska\Controller;

use Doska\Http\Loopback;
use Doska\Http\Meta;
use Doska\Mcp\McpEndpoint;
use Doska\Mcp\ToolRunner;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Loopback check and response for the shared stateless MCP endpoint.
 */
final class McpController
{
    public function __construct(
        private readonly ToolRunner $tools,
        private readonly bool $allowRemoteAccess,
        /** @var list<string> */
        private readonly array $allowedHosts = [],
    ) {
    }

    public function __invoke(Request $request): Response
    {
        if (!Loopback::allows($request, $this->allowRemoteAccess)) {
            return new JsonResponse([
                'jsonrpc' => '2.0',
                'id' => null,
                'error' => ['code' => -32001, 'message' => 'Doska answers only on loopback.'],
            ], 403);
        }

        $result = McpEndpoint::handle($this->tools, Meta::of($request, $this->allowedHosts));
        if (null === $result['body']) {
            return new Response('', $result['status']);
        }

        return new JsonResponse($result['body'], $result['status']);
    }
}
