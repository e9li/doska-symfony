<?php

declare(strict_types=1);

namespace Doska\Shared;

/**
 * A tag, quoted attribute, comment or raw-text region may span several
 * chunks of literal HTML separated by Twig expressions.
 */
final class HtmlScanner
{
    private bool $inTag = false;
    private bool $inComment = false;
    private ?string $quote = null;
    private ?string $raw = null;

    public function suspended(): bool
    {
        return $this->inTag || $this->inComment || null !== $this->raw;
    }

    /**
     * @return \Generator<int, array{string, int, int, ?int}> Lowercase tag (with
     *     closing slash), start, end of name and end of tag if in this chunk.
     */
    public function tags(string $html): \Generator
    {
        $length = strlen($html);
        $offset = 0;
        while ($offset < $length) {
            if ($this->inTag) {
                $offset = $this->tagEnd($html, $offset);
                continue;
            }
            if ($this->inComment) {
                $end = strpos($html, '-->', $offset);
                if (false === $end) {
                    return;
                }
                $this->inComment = false;
                $offset = $end + 3;
                continue;
            }
            if (null !== $this->raw) {
                if (!preg_match('~</'.$this->raw.'(?=[\s>/])~i', $html, $close, PREG_OFFSET_CAPTURE, $offset)) {
                    return;
                }
                $this->raw = null;
                $offset = $close[0][1];
            }
            if (!preg_match('~<!--|</?[a-zA-Z][a-zA-Z0-9:-]*(?=[\s>/])~', $html, $match, PREG_OFFSET_CAPTURE, $offset)) {
                return;
            }
            [$token, $start] = $match[0];
            $afterName = $start + strlen($token);
            if ('<!--' === $token) {
                $this->inComment = true;
                $offset = $afterName;
                continue;
            }
            $tag = strtolower(substr($token, 1));
            if (in_array($tag, ['script', 'style', 'textarea', 'title'], true)) {
                $this->raw = $tag;
            }
            $this->inTag = true;
            $offset = $this->tagEnd($html, $afterName);
            yield [$tag, $start, $afterName, $this->inTag ? null : $offset];
        }
    }

    private function tagEnd(string $html, int $offset): int
    {
        $length = strlen($html);
        while ($offset < $length) {
            $offset += strcspn($html, $this->quote ?? "'\">", $offset);
            if ($offset === $length) {
                break;
            }
            $char = $html[$offset++];
            if (null !== $this->quote) {
                $this->quote = null;
            } elseif ('>' === $char) {
                $this->inTag = false;
                break;
            } else {
                $this->quote = $char;
            }
        }

        return $offset;
    }
}
