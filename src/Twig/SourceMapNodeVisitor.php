<?php

declare(strict_types=1);

namespace Doska\Twig;

use Doska\Http\PathScope;
use Doska\Shared\HtmlScanner;
use Twig\Environment;
use Twig\Source;
use Twig\Node\BlockNode;
use Twig\Node\BlockReferenceNode;
use Twig\Node\Expression\ArrayExpression;
use Twig\Node\Expression\ConstantExpression;
use Twig\Node\Expression\Unary\SpreadUnary;
use Twig\Node\IncludeNode;
use Twig\Node\ModuleNode;
use Twig\Node\Node;
use Twig\Node\PrintNode;
use Twig\Node\TextNode;
use Twig\NodeVisitor\NodeVisitorInterface;

/**
 * Stamps literal opening tags with data-doska-loc and wraps blocks, includes,
 * and templates in source comments. The line on the attribute follows Annotai:
 * a re-render keeps the line on the element, and the comments carry the frame.
 */
final class SourceMapNodeVisitor implements NodeVisitorInterface
{
    private HtmlScanner $html;

    /** @var array<string, true> block names whose call site sits in raw text */
    private array $rawBlocks = [];

    private int $blockRawDepth = 0;

    public function __construct(private readonly string $projectDir)
    {
        $this->html = new HtmlScanner();
    }

    public function enterNode(Node $node, Environment $env): Node
    {
        if ($node instanceof ModuleNode) {
            $this->html = new HtmlScanner();
            $this->rawBlocks = [];
            $this->blockRawDepth = 0;
        }

        if ($node instanceof BlockReferenceNode && $this->suspended()) {
            $this->rawBlocks[$node->getAttribute('name')] = true;
        }

        if ($node instanceof BlockNode && isset($this->rawBlocks[$node->getAttribute('name')])) {
            ++$this->blockRawDepth;
        }

        if (!$node instanceof TextNode || $this->blockRawDepth > 0) {
            return $node;
        }

        $source = $node->getSourceContext();
        $name = $source?->getName() ?? '';
        if (!$this->maps($name)) {
            return $node;
        }

        [$file] = $this->located($source);
        $original = $node->getAttribute('data');
        $stamped = $this->stamp($original, $file, $node->getTemplateLine());
        if ($stamped !== $original) {
            return new MappedTextNode($stamped, $node->getTemplateLine(), $original);
        }

        return $node;
    }

    public function leaveNode(Node $node, Environment $env): ?Node
    {
        $sourceName = $node->getSourceContext()?->getName() ?? '';

        if ($node instanceof BlockNode && isset($this->rawBlocks[$node->getAttribute('name')])) {
            $this->blockRawDepth = max(0, $this->blockRawDepth - 1);

            return $node;
        }

        if ($node instanceof ModuleNode && $this->maps($sourceName)) {
            $node->getNode('display_start')->setNode(
                'doska_open',
                new RuntimeCommentNode('openTemplate', $sourceName),
            );
            $node->getNode('display_end')->setNode(
                'doska_close',
                new RuntimeCommentNode('closeTemplate', $sourceName),
            );

            return $node;
        }

        if (!$this->maps($sourceName)) {
            return $node;
        }

        if ($this->suspended()) {
            // A template can be rendered both normally and inside a title,
            // script, attribute or comment (even with `only` or inheritance).
            if ($node instanceof IncludeNode || $node instanceof BlockReferenceNode || $this->isComponent($node)
                || ($node instanceof PrintNode && $this->containsInclude($node))) {
                return new RawOutputNode($node);
            }

            return $node;
        }

        if ($node instanceof BlockNode) {
            if (!$this->blockHasMarkup($node->getNode('body'))) {
                return $node;
            }
            [$file, $scope] = $this->located($node->getSourceContext());
            $line = $node->getTemplateLine();
            $name = 'block:'.$node->getAttribute('name');
            $node->setNode('body', new Node([
                new MappedTextNode(Comments::open($name, $file, $line, $scope), $line),
                $node->getNode('body'),
                new MappedTextNode(Comments::close($name), $line),
            ]));

            return $node;
        }

        if ($node instanceof IncludeNode || $this->isComponent($node)) {
            [$file, $scope] = $this->located($node->getSourceContext());
            $line = $node->getTemplateLine();
            $arguments = $this->isComponent($node) ? $this->componentArguments($node) : null;

            return new Node([
                new MappedTextNode(Comments::caller($file, $line, $scope, $arguments), $line),
                $node,
            ]);
        }

        return $node;
    }

    public function getPriority(): int
    {
        return 0;
    }

    /**
     * Filesystem path when the loader has one. A string template keeps its name.
     *
     * @return array{0: string, 1: string}
     */
    private function located(?Source $source): array
    {
        $path = $source?->getPath() ?? '';
        $name = $source?->getName() ?? '';

        return PathScope::locate('' !== $path ? $path : $name, $this->projectDir);
    }

    private function maps(string $name): bool
    {
        return '' !== $name
            && PathScope::isHtmlTemplate($name)
            && !PathScope::isSkippedTemplate($name);
    }

    private function isComponent(Node $node): bool
    {
        $class = 'Symfony\\UX\\TwigComponent\\Twig\\ComponentNode';

        return class_exists($class) && $node instanceof $class;
    }

    /**
     * Literal arguments written on the component call. A Twig expression is
     * recorded as name=…, and a spread as .... Includes have no arguments.
     * The comment cannot hold "--", so Comments::safe strips it.
     */
    private function componentArguments(Node $node): ?string
    {
        if (!$node->hasNode('props')) {
            return null;
        }

        $props = $node->getNode('props');
        if (!$props instanceof ArrayExpression) {
            return null;
        }

        $parts = [];
        foreach ($props->getKeyValuePairs() as $pair) {
            $value = $pair['value'];
            if ($value instanceof SpreadUnary) {
                $parts[] = '...';
                continue;
            }
            $key = $pair['key'];
            if (!$key instanceof ConstantExpression || !\is_string($key->getAttribute('value'))) {
                continue;
            }
            $name = $key->getAttribute('value');
            if (1 !== preg_match('/^[A-Za-z_@:][A-Za-z0-9_.:@-]*$/', $name)) {
                continue;
            }
            $parts[] = $this->formatArgument($name, $value);
        }

        if ([] === $parts) {
            return null;
        }

        $text = implode(' ', $parts);
        if (\strlen($text) > 500) {
            $text = rtrim(substr($text, 0, 496)).'…';
        }

        return $text;
    }

    private function formatArgument(string $name, Node $value): string
    {
        if (!$value instanceof ConstantExpression) {
            return $name.'=…';
        }

        $literal = $value->getAttribute('value');
        if (true === $literal) {
            return $name;
        }
        if (false === $literal) {
            return $name.'=false';
        }
        if (null === $literal) {
            return $name.'=null';
        }
        if (\is_int($literal) || \is_float($literal)) {
            return $name.'='.$literal;
        }

        $text = str_replace(["\r\n", "\r", "\n", '"'], [' ', ' ', ' ', '\\"'], (string) $literal);

        return $name.'="'.$text.'"';
    }

    private function containsInclude(Node $node): bool
    {
        if ($node instanceof \Twig\Node\Expression\FunctionExpression && $node->getAttribute('name') === 'include') {
            return true;
        }
        foreach ($node as $child) {
            if ($this->containsInclude($child)) {
                return true;
            }
        }

        return false;
    }

    /**
     * A text-only block, such as a page title, must not gain HTML comments.
     * Browsers treat comments inside title as text.
     */
    private function blockHasMarkup(Node $node): bool
    {
        if ($node instanceof MappedTextNode || ($node instanceof TextNode && preg_match('/<[a-zA-Z]/', $node->getAttribute('data')))) {
            return true;
        }
        if ($node instanceof IncludeNode || $this->isComponent($node)) {
            return true;
        }
        foreach ($node as $child) {
            if ($child instanceof Node && $this->blockHasMarkup($child)) {
                return true;
            }
        }

        return false;
    }

    private function suspended(): bool
    {
        return $this->html->suspended() || $this->blockRawDepth > 0;
    }

    /**
     * Insert data-doska-loc on every literal opening tag. The line is the text
     * node's start line plus the newlines before that tag, so a multi-line
     * chunk still points at the tag. script, style, and textarea contents
     * are copied through, and the raw-text state survives the next Twig tag.
     */
    private function stamp(string $data, string $file, int $baseLine): string
    {
        $out = '';
        $offset = 0;
        $fileAttr = htmlspecialchars($file, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $line = $baseLine;
        foreach ($this->html->tags($data) as [$tag, , $afterName]) {
            if ('/' === $tag[0] || ' data-doska-loc=' === substr($data, $afterName, 16)) {
                continue;
            }
            $chunk = substr($data, $offset, $afterName - $offset);
            $line += substr_count($chunk, "\n");
            $out .= $chunk.' data-doska-loc="'.$fileAttr.':'.$line.'"';
            $offset = $afterName;
        }

        return $out.substr($data, $offset);
    }
}
