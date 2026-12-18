<?php

declare(strict_types=1);

namespace Doska\Twig;

use Doska\Http\PathScope;
use ReflectionClass;
use ReflectionProperty;
use Twig\Loader\LoaderInterface;

/**
 * Renders the open and close comments around a Twig template.
 *
 * When Symfony UX Twig Component is installed, a class component also carries
 * the PHP file that defines it.
 */
final class SourceMapRuntime
{
    /** @internal Scoped by RawOutputNode in compiled templates. */
    public int $rawDepth = 0;

    /** @var array<string, string>|null template name => "path:line" */
    private ?array $classByTemplate = null;

    /** @var array<string, array{0: string, 1: string}> */
    private array $placed = [];

    public function __construct(
        private readonly string $projectDir,
        private readonly ?object $componentFactory = null,
        private readonly ?LoaderInterface $loader = null,
    ) {
    }

    public function openTemplate(string $name): string
    {
        if ($this->rawDepth || !$this->maps($name)) {
            return '';
        }

        [$file, $scope] = $this->place($name);
        $extra = $this->classFile($name);

        return Comments::open(PathScope::frameName($name), $file, 1, $scope, $extra);
    }

    public function closeTemplate(string $name): string
    {
        if ($this->rawDepth || !$this->maps($name)) {
            return '';
        }

        return Comments::close(PathScope::frameName($name));
    }

    private function maps(string $name): bool
    {
        return PathScope::isHtmlTemplate($name) && !PathScope::isSkippedTemplate($name);
    }

    /**
     * The comment name stays the Twig name. The file is the path on disk,
     * relative to the project when the template lives inside it.
     *
     * @return array{0: string, 1: string}
     */
    private function place(string $name): array
    {
        if (isset($this->placed[$name])) {
            return $this->placed[$name];
        }

        $candidate = $name;
        if (null !== $this->loader) {
            try {
                $path = $this->loader->getSourceContext($name)->getPath();
                if ('' !== $path) {
                    $candidate = $path;
                }
            } catch (\Throwable) {
                // A missing template keeps the logical name.
            }
        }

        return $this->placed[$name] = PathScope::locate($candidate, $this->projectDir);
    }

    private function classFile(string $name): ?string
    {
        [$file] = PathScope::locate($name, $this->projectDir);

        return $this->classMap()[$name] ?? $this->classMap()[$file] ?? null;
    }

    /**
     * @return array<string, string>
     */
    private function classMap(): array
    {
        if (null !== $this->classByTemplate) {
            return $this->classByTemplate;
        }

        $this->classByTemplate = [];
        if (null === $this->componentFactory) {
            return $this->classByTemplate;
        }

        try {
            $property = new ReflectionProperty($this->componentFactory, 'config');
            $config = $property->getValue($this->componentFactory);
        } catch (\ReflectionException) {
            return $this->classByTemplate;
        }

        if (!is_array($config)) {
            return $this->classByTemplate;
        }

        foreach ($config as $meta) {
            if (!is_array($meta)) {
                continue;
            }
            $template = $meta['template'] ?? null;
            $class = $meta['class'] ?? null;
            if (!is_string($template) || !is_string($class) || !class_exists($class)) {
                continue;
            }

            $reflection = new ReflectionClass($class);
            $filename = $reflection->getFileName();
            if (!is_string($filename)) {
                continue;
            }

            [$path] = PathScope::locate($filename, $this->projectDir);
            $location = $path.':'.$reflection->getStartLine();
            $this->classByTemplate[$template] = $location;
            [$relativeTemplate] = PathScope::locate($template, $this->projectDir);
            $this->classByTemplate[$relativeTemplate] = $location;
        }

        return $this->classByTemplate;
    }
}
