<?php

declare(strict_types=1);

namespace Doska\Notes;

use Doska\Shared\RequestMeta;

/**
 * The toolbar's note routes: list, add and delete. It does not speak MCP.
 * Each package checks that the client is local, then turns the result into
 * its own response.
 */
final class NoteEndpoint
{
    /**
     * @return array{status: int, body: array<string, mixed>|null}
     */
    public static function handle(NoteStore $notes, RequestMeta $request, ?string $id = null): array
    {
        if (!$request->hostAllowed()) {
            return ['status' => 403, 'body' => ['error' => 'Doska refuses this host.']];
        }
        if ($request->crossSite()) {
            return ['status' => 403, 'body' => ['error' => 'Doska refuses requests from another site.']];
        }

        $method = strtoupper($request->method);
        if (('GET' === $method || 'HEAD' === $method) && null === $id) {
            return ['status' => 200, 'body' => ['notes' => $notes->all()]];
        }

        if ('DELETE' === $method && null !== $id) {
            try {
                $notes->delete($id);
            } catch (NoteException $exception) {
                return ['status' => 404, 'body' => ['error' => $exception->getMessage()]];
            }

            return ['status' => 204, 'body' => null];
        }

        if ('POST' === $method && null === $id) {
            if (!$request->json()) {
                return ['status' => 415, 'body' => ['error' => 'Send the note as application/json.']];
            }
            if (strlen($request->body) > 100_000) {
                return ['status' => 413, 'body' => ['error' => 'Note is too large.']];
            }
            try {
                $decoded = json_decode($request->body, true, 32, JSON_THROW_ON_ERROR);
            } catch (\JsonException) {
                return ['status' => 400, 'body' => ['error' => 'Expected a JSON object.']];
            }
            if (!is_array($decoded) || array_is_list($decoded)) {
                return ['status' => 400, 'body' => ['error' => 'Expected a JSON object.']];
            }
            try {
                $note = $notes->add(NotePayload::fromBody($decoded));
            } catch (\InvalidArgumentException $exception) {
                return ['status' => 422, 'body' => ['error' => $exception->getMessage()]];
            }

            return ['status' => 201, 'body' => ['id' => $note['id'], 'status' => $note['status']]];
        }

        return ['status' => 405, 'body' => ['error' => 'Method not allowed.']];
    }
}
