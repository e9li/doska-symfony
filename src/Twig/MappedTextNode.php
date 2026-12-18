<?php

declare(strict_types=1);

namespace Doska\Twig;

use Twig\Attribute\YieldReady;
use Twig\Compiler;
use Twig\Node\Node;
use Twig\Node\NodeOutputInterface;

#[YieldReady]
final class MappedTextNode extends Node implements NodeOutputInterface
{
    public function __construct(string $mapped, int $lineno, string $original = '')
    {
        parent::__construct([], ['mapped' => $mapped, 'original' => $original], $lineno);
    }

    public function compile(Compiler $compiler): void
    {
        $compiler
            ->addDebugInfo($this)
            ->write('yield ($this->env->getRuntime(')
            ->string(SourceMapRuntime::class)
            ->raw(')->rawDepth ? ')
            ->string($this->getAttribute('original'))
            ->raw(' : ')
            ->string($this->getAttribute('mapped'))
            ->raw(");\n");
    }
}
