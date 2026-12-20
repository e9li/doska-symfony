<img src="assets/icon.svg" alt="Doska logo" width="84" height="75">

# Doska for Symfony

Dev-only Symfony toolbar. Point at an element, write a note, and copy a prompt that names the controller, the Twig file and line, and the Symfony UX component. A connected agent can also read and resolve notes through the stateless MCP endpoint.

The bundle does nothing unless `kernel.debug` is true. Register it for the `dev` and `test` environments only.

## Install

```bash
composer require --dev doska/symfony
```

```php
// config/bundles.php
Doska\DoskaBundle::class => ['dev' => true, 'test' => true],
```

```yaml
# config/routes/doska.yaml
when@dev:
    doska:
        resource: '@DoskaBundle/config/routes.php'
```

If the app firewall starts a session for every URL, exclude `/_doska` the same way as `/_profiler` and `/_wdt`. The routes are stateless.

Clear the cache once so Twig recompiles with the source map:

```bash
php bin/console cache:clear
```

## Using the toolbar

Choose **Inspect** (Alt+Shift+I), select an element, describe the change, and click **Copy prompt**. Paste the prompt into your coding assistant. Copy uses only the clipboard. The package includes the bundled script, so your app needs no JavaScript build step.

- **Selecting:** With **Inspect** on, click a link to select it. Right-click to choose a parent element.
- **Across pages:** Turn **Inspect** off, follow a link within the same site and tab, then turn **Inspect** back on. You can continue at the end of your draft. Line breaks and each selection's original page are preserved.
- **Dialogs, popovers, and menus:** Open the overlay first, then click **Inspect**. For a hover menu, press Alt+Shift+I without moving the pointer. Select elements, click the prompt to type, and press Escape to return focus to the previous control.
- **Twig components:** The prompt includes the call site, arguments, and exact template line. Choose an editor under **Position**. Command-click (Ctrl-click) opens the template that uses the component. Option-click (Alt-click) or **Template** in the element list opens the component template.
- **Optional notes:** **Add** saves a note to `var/doska/notes.json` for a connected agent. **Notes** shows replies and numbered element references. If a draft exceeds 20 elements or 8,000 characters including reference markers, use **Copy prompt** to keep the whole draft.

See the [canonical Doska README](https://git.e9li.com/e9li/doska) for the prompt contents, configuration, accessibility checks, notes panel, and agent setup. Development happens in that monorepo; this package repository is generated and is read-only.

## License

MIT
