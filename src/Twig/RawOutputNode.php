<?php

declare(strict_types=1);

namespace Doska\Twig;

use Twig\Attribute\YieldReady;
use Twig\Compiler;
use Twig\Node\Node;
use Twig\Node\NodeOutputInterface;

/** Disable mapping only for the duration of this nested render. */
#[YieldReady]
final class RawOutputNode extends Node implements NodeOutputInterface
{
    public function __construct(Node $body)
    {
        parent::__construct(['body' => $body], [], $body->getTemplateLine());
    }

    public function compile(Compiler $compiler): void
    {
        $runtime = '$this->env->getRuntime(\\'.SourceMapRuntime::class.'::class)';
        $compiler
            ->write('++'.$runtime."->rawDepth;\n")
            ->write("try {\n")->indent()
            ->subcompile($this->getNode('body'))
            ->outdent()->write("} finally {\n")->indent()
            ->write('--'.$runtime."->rawDepth;\n")
            ->outdent()->write("}\n");
    }
}
