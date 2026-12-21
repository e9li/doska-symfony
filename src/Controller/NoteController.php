<?php

declare(strict_types=1);

namespace Doska\Controller;

use Doska\Http\Loopback;
use Doska\Http\Meta;
use Doska\Notes\NoteEndpoint;
use Doska\Notes\NoteStore;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The toolbar posts a note here and reads the list back. It does not speak MCP.
 */
final class NoteController
{
    public function __construct(
        private readonly NoteStore $notes,
        private readonly bool $allowRemoteAccess,
        /** @var list<string> */
        private readonly array $allowedHosts = [],
    ) {
    }

    public function index(Request $request): Response
    {
        return $this->handle($request);
    }

    public function delete(Request $request, string $id): Response
    {
        return $this->handle($request, $id);
    }

    public function create(Request $request): Response
    {
        return $this->handle($request);
    }

    private function handle(Request $request, ?string $id = null): Response
    {
        if (!Loopback::allows($request, $this->allowRemoteAccess)) {
            return new JsonResponse(['error' => 'Doska answers only on loopback.'], 403);
        }

        $result = NoteEndpoint::handle($this->notes, Meta::of($request, $this->allowedHosts), $id);
        if (null === $result['body']) {
            return new Response('', $result['status']);
        }

        return new JsonResponse($result['body'], $result['status']);
    }
}
