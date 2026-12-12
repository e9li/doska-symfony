/**
 * Doska toolbar.
 *
 * Source comments are produced by the PHP bundle. The grammar matches
 * Doska\Twig\Comments. The stack walk follows Annotai: comments give the
 * frame, and data-doska-loc on the element gives the line.
 */
const openRe = /^\s*<([^>]+)>\s+(\S+):(\d+)\s+\((app|vendor|external)\)(?:\s+\|\s+(.+?))?\s*$/;
const closeRe = /^\s*<\/([^>]+)>\s*$/;
const callerRe = /^\s*@caller\s+(\S+):(\d+)\s+\((app|vendor|external)\)(?:\s+\|\s+(.+?))?\s*$/;

function resolveSource(el) {
    const iterator = document.createNodeIterator(document.documentElement, NodeFilter.SHOW_COMMENT);
    const stack = [];
    let pendingCaller = null;
    let comment;
    while ((comment = iterator.nextNode())) {
        if (!(el.compareDocumentPosition(comment) & Node.DOCUMENT_POSITION_PRECEDING)) {
            break;
        }
        const text = comment.nodeValue ?? "";
        let match;
        if ((match = callerRe.exec(text))) {
            pendingCaller = { file: match[1], line: Number(match[2]), scope: match[3] };
            const args = match[4] ? match[4].trim() : "";
            if (args !== "") {
                pendingCaller.arguments = args;
            }
        } else if ((match = openRe.exec(text))) {
            stack.push({
                name: match[1],
                file: match[2],
                line: Number(match[3]),
                scope: match[4],
                extra: match[5] ? match[5].trim() : null,
                caller: pendingCaller,
            });
            pendingCaller = null;
        } else if ((match = closeRe.exec(text))) {
            if (stack.length > 0 && stack[stack.length - 1].name === match[1]) {
                stack.pop();
            }
            pendingCaller = null;
        }
    }

    const loc = el.getAttribute("data-doska-loc");
    let file = null;
    let line = null;
    if (loc) {
        const index = loc.lastIndexOf(":");
        file = loc.slice(0, index);
        line = Number(loc.slice(index + 1));
    } else if (stack.length > 0) {
        const frame = stack[stack.length - 1];
        file = frame.file;
        line = frame.line;
    }

    return { file, line, stack };
}

function frameLabel(frame) {
    if (!frame) {
        return null;
    }
    if (frame.name === "controller") {
        return frame.extra ? frame.extra.split(" route:")[0] : "controller";
    }
    if (frame.name.startsWith("block:")) {
        return frame.name.slice(6);
    }
    const slash = frame.name.lastIndexOf("/");
    return slash === -1 ? frame.name : frame.name.slice(slash + 1);
}

function componentLabel(stack) {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
        const frame = stack[i];
        if (frame.name !== "controller" && !frame.name.startsWith("block:")) {
            return frameLabel(frame);
        }
    }
    return null;
}

function cssPath(el) {
    const parts = [];
    let node = el;
    while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.body && parts.length < 4) {
        let piece = node.tagName.toLowerCase();
        if (node.id) {
            piece += "#" + CSS.escape(node.id);
            parts.unshift(piece);
            break;
        }
        const className = typeof node.className === "string"
            ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2)
            : [];
        if (className.length > 0) {
            piece += className.map((name) => "." + CSS.escape(name)).join("");
        }
        parts.unshift(piece);
        node = node.parentElement;
    }
    return parts.join(" > ");
}

function uxDetails(el) {
    const lines = [];
    const stimulus = el.closest("[data-controller]");
    if (stimulus) {
        const names = stimulus.getAttribute("data-controller") || "";
        lines.push("Stimulus:", names.trim() + " on " + stimulus.tagName.toLowerCase() + (stimulus.id ? "#" + stimulus.id : ""));
        const app = window.Stimulus;
        if (app && names.trim()) {
            const identifier = names.trim().split(/\s+/)[0];
            const controller = app.getControllerForElementAndIdentifier?.(stimulus, identifier);
            if (controller && controller.constructor?.values) {
                lines.push("values: " + Object.keys(controller.constructor.values).join(", "));
            }
        }
    }

    const live = el.closest("[data-live-name-value]");
    if (live) {
        lines.push("", "Live Component:", live.getAttribute("data-live-name-value") || "");
        const props = live.getAttribute("data-live-props-value");
        if (props && props.length <= 500) {
            lines.push("props: " + props);
        }
    }

    const frame = el.closest("turbo-frame");
    if (frame) {
        lines.push("", "Turbo frame:", (frame.id || "(no id)") + (frame.getAttribute("src") ? " src=" + frame.getAttribute("src") : ""));
    }

    return lines.join("\n").trim();
}

function treeText(stack) {
    const lines = [];
    for (let i = stack.length - 1; i >= 0; i -= 1) {
        const frame = stack[i];
        if (frame.name === "controller") {
            const controller = frame.extra ? frame.extra.split(" route:")[0] : frame.file;
            lines.push("entrypoint: " + controller);
            break;
        }
        if (frame.caller) {
            lines.push(frame.caller.file + ":" + frame.caller.line + ": " + frame.name);
        } else {
            lines.push(frame.file + ":" + frame.line + ": " + frame.name);
        }
    }
    return lines.join("\n");
}

function definitionText(stack) {
    const seen = new Set();
    const lines = [];
    for (const frame of stack) {
        if (frame.name === "controller" || frame.name.startsWith("block:")) {
            continue;
        }
        const key = frame.name + " " + frame.file;
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        lines.push(frame.name + ": " + frame.file + ":" + frame.line);
        if (frame.extra && frame.extra.startsWith("content ")) {
            lines.push(frame.extra);
        } else if (frame.extra && !frame.extra.includes(" route:")) {
            lines.push(frame.name + " class: " + frame.extra);
        }
    }
    return lines.join("\n");
}

function uxParts(el) {
    const stimulusEl = el.closest("[data-controller]");
    let stimulus = null;
    if (stimulusEl) {
        const names = (stimulusEl.getAttribute("data-controller") || "").trim();
        const values = [];
        const app = window.Stimulus;
        if (app && names) {
            const identifier = names.split(/\s+/)[0];
            const controller = app.getControllerForElementAndIdentifier?.(stimulusEl, identifier);
            if (controller?.constructor?.values) {
                values.push(...Object.keys(controller.constructor.values));
            }
        }
        stimulus = {
            controllers: names,
            element: stimulusEl.tagName.toLowerCase() + (stimulusEl.id ? "#" + stimulusEl.id : ""),
            values,
        };
    }

    const liveEl = el.closest("[data-live-name-value]");
    let live = null;
    if (liveEl) {
        const props = liveEl.getAttribute("data-live-props-value");
        live = {
            name: liveEl.getAttribute("data-live-name-value") || "",
            props: props && props.length <= 500 ? props : null,
        };
    }

    const frame = el.closest("turbo-frame");
    const turbo = frame ? { id: frame.id || null, src: frame.getAttribute("src") } : null;
    return { stimulus, live, turbo };
}

function pageSnapshot(config, mode) {
    const page = {
        url: location.href,
        route: config && config.route ? config.route : null,
        controller: config && config.controller ? config.controller : null,
        source: config && config.source ? config.source : null,
    };
    if (config && config.engine === "kirby" && (mode === "dev" || mode === "content")) {
        page.mode = mode;
    }
    return page;
}

function elementInfo(el, page) {
    const source = resolveSource(el);
    const text = (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const selected = window.getSelection();
    const selectedText = selected && el.contains(selected.anchorNode) ? selected.toString().trim() : "";
    const parts = uxParts(el);
    const call = componentCall(source);
    const info = {
        tagName: el.tagName.toLowerCase(),
        selector: cssPath(el),
        textContent: text,
        selectedText,
        file: call ? call.file : source.file,
        line: call ? call.line : source.line,
        templateFile: call ? source.file : null,
        templateLine: call ? source.line : null,
        arguments: call && call.arguments ? call.arguments : null,
        stack: source.stack,
        ux: uxDetails(el),
        stimulus: parts.stimulus,
        live: parts.live,
        turbo: parts.turbo,
    };
    if (page && page.url) {
        info.page = page;
    }
    return info;
}

function contentAddress(stack) {
    let page = null;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
        const extra = stack[i].extra || "";
        if (!extra.startsWith("content ")) {
            continue;
        }
        if (extra.includes(" block ")) {
            return extra;
        }
        if (!page) {
            page = extra;
        }
    }
    return page;
}

function referenceMode(info, fallback) {
    const mode = info.page && info.page.mode;
    if (mode === "dev" || mode === "content") {
        return mode;
    }
    return fallback;
}

function selectedPageText(page) {
    if (!page || !page.url) {
        return "";
    }
    const lines = [
        "Selected on:",
        "url: " + page.url,
        "controller: " + (page.controller || ""),
        "source: " + (page.source || ""),
        "route: " + (page.route || ""),
    ];
    if (page.mode === "dev" || page.mode === "content") {
        lines.push("mode: " + page.mode);
    }
    return lines.join("\n");
}

function frameworkDetails(info, mode) {
    const parts = [];
    const selected = selectedPageText(info.page);
    if (selected) {
        parts.push(selected, "");
    }
    if (mode === "content" || mode === "dev") {
        const address = contentAddress(info.stack);
        if (mode === "content") {
            parts.push(address
                ? "Content mode. Change the stored field. Leave the PHP alone.\n\n" + address
                : "Content mode. This element has no content field. The text may be written in the template.");
        } else {
            parts.push("Dev mode. Edit the PHP template or snippet. Leave the content file alone.");
        }
        parts.push("");
    }
    if (info.templateFile) {
        parts.push("The component is used at:", "", info.file + ":" + info.line);
        if (info.arguments) {
            parts.push("", "Arguments:", info.arguments);
        }
        parts.push("", "The component template is at:", "", info.templateFile + ":" + info.templateLine, "");
    } else if (info.file) {
        parts.push("The element source is at:", "", info.file + ":" + info.line, "");
    }
    const tree = treeText(info.stack);
    if (tree) {
        parts.push("Component rendering tree (from innermost to outermost):", "", tree, "");
    }
    const definitions = definitionText(info.stack);
    if (definitions) {
        parts.push("Component definition locations:", "", definitions, "");
    }
    if (info.ux) {
        parts.push(info.ux);
    }
    return parts.join("\n").trim();
}

function buildPrompt(config, chips, userText, mode) {
    const kirbyMode = config.engine === "kirby" ? mode : null;
    const references = chips.map((info, index) => {
        const body = [
            "<reference id=\"" + index + "\" type=\"selected_element\">",
            "<description>",
            "The user has selected a " + info.tagName + " element.",
            "</description>",
            "<selector>",
            info.selector,
            "</selector>",
        ];
        if (info.page && info.page.url) {
            body.push("<url>", info.page.url, "</url>");
        }
        body.push(
            "<framework-details>",
            frameworkDetails(info, referenceMode(info, kirbyMode)),
            "</framework-details>",
        );
        if (info.textContent) {
            body.push("<text-content>", info.textContent, "</text-content>");
        }
        if (info.selectedText) {
            body.push("<selected-text>", info.selectedText, "</selected-text>");
        }
        body.push("</reference>", "");
        return body.join("\n");
    });

    const page = [
        "<context name=\"current-page\">",
        "The user is looking at a page.",
        "<url>",
        location.href,
        "</url>",
        "<framework-details>",
        "Page render information:",
        "controller: " + (config.controller || ""),
        "source: " + (config.source || ""),
        "route: " + (config.route || ""),
        ...(config.engine === "kirby" && mode ? ["mode: " + mode] : []),
        "</framework-details>",
        "</context>",
    ];

    return [
        "<user_prompt>",
        userText.trim(),
        "</user_prompt>",
        "",
        page.join("\n"),
        "",
        "<references>",
        "",
        references.join("\n"),
        "</references>",
    ].join("\n");
}

function noteBody(config, content, mode) {
    return {
        text: content.text,
        url: location.href,
        controller: config.controller || null,
        source: config.source || null,
        route: config.route || null,
        mode: config.engine === "kirby" ? (mode || null) : null,
        elements: content.chips.map((info) => {
            const page = info.page || {};
            const chipMode = page.mode === "dev" || page.mode === "content" ? page.mode : null;
            return {
                tag: info.tagName,
                selector: info.selector,
                location: info.file ? info.file + ":" + info.line : null,
                file: info.file,
                line: info.line,
                stack: info.stack,
                text: info.textContent,
                selectedText: info.selectedText || "",
                url: page.url || null,
                route: page.route || null,
                controller: page.controller || null,
                source: page.source || null,
                mode: chipMode,
                stimulus: info.stimulus || null,
                live: info.live || null,
                turbo: info.turbo || null,
            };
        }),
    };
}

const DRAFT_KEY = "doska.draft";

function chipLabel(info) {
    const stack = Array.isArray(info.stack) ? info.stack : [];
    const name = componentLabel(stack) || info.tagName || "element";
    const url = info.page && info.page.url;
    if (!url || samePage(url)) {
        return name;
    }
    const path = notePath(url);
    return path ? name + " · " + path : name;
}

function draftRecord(parts, open) {
    const list = Array.isArray(parts) ? parts.filter((part) => part && (part.type === "text" || part.type === "chip")) : [];
    const meaningful = list.some((part) => {
        if (part.type === "chip" && part.info) {
            return true;
        }
        return part.type === "text" && typeof part.text === "string" && part.text.trim() !== "";
    });
    if (!open && !meaningful) {
        return null;
    }
    return { open: Boolean(open), parts: list };
}

function readDraft() {
    try {
        const raw = sessionStorage.getItem(DRAFT_KEY);
        if (!raw) {
            return null;
        }
        const draft = JSON.parse(raw);
        if (!draft || !Array.isArray(draft.parts)) {
            return null;
        }
        return { open: Boolean(draft.open), parts: draft.parts };
    } catch {
        return null;
    }
}

function writeDraft(parts, open) {
    try {
        const record = draftRecord(parts, open);
        if (!record) {
            sessionStorage.removeItem(DRAFT_KEY);
            return;
        }
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(record));
    } catch {
        // Ignore storage failures.
    }
}

function editorParts(nodes) {
    const parts = [];
    for (const node of nodes) {
        if (node.nodeType === Node.TEXT_NODE) {
            parts.push({ type: "text", text: node.textContent || "" });
        } else if (node.dataset && node.dataset.chip && node._info) {
            parts.push({ type: "chip", info: node._info });
        }
    }
    return parts;
}

function navigationLink(el) {
    if (!(el instanceof Element)) {
        return null;
    }
    const link = el.closest("a[href]");
    if (!link || isSkipped(link)) {
        return null;
    }
    const href = (link.getAttribute("href") || "").trim();
    if (href === "" || href === "#" || href.toLowerCase().startsWith("javascript:")) {
        return null;
    }
    return link;
}

function readConfig(host) {
    try {
        return JSON.parse(host.getAttribute("data-config") || "{}");
    } catch {
        return {};
    }
}

const DOCKS = ["top", "right", "bottom", "left"];
const PANEL_FOR_TOOL = { inspect: "composer", a11y: "a11y", notes: "notes", settings: "settings", help: "help" };
const NOTE_STATUSES = ["pending", "acknowledged", "resolved", "dismissed"];
const NOTE_LABELS = {
    pending: "Pending",
    acknowledged: "Acknowledged",
    resolved: "Resolved",
    dismissed: "Dismissed",
};

function notePreview(text) {
    return (text || "").replace(/\[selected_element\]\(reference#\d+\)/g, " ").replace(/\s+/g, " ").trim();
}

function notePath(url) {
    try {
        const target = new URL(url, location.href);
        return target.pathname + target.search;
    } catch {
        return "";
    }
}

function samePage(url) {
    try {
        const target = new URL(url, location.href);
        return target.origin === location.origin && target.pathname === location.pathname && target.search === location.search;
    } catch {
        return false;
    }
}

function timeAgo(iso) {
    const then = Date.parse(iso || "");
    if (Number.isNaN(then)) {
        return "";
    }
    const minutes = Math.round((Date.now() - then) / 60000);
    if (minutes < 1) {
        return "just now";
    }
    if (minutes < 60) {
        return minutes + "m";
    }
    const hours = Math.round(minutes / 60);
    if (hours < 24) {
        return hours + "h";
    }
    return Math.round(hours / 24) + "d";
}

function storedMode() {
    try {
        const value = localStorage.getItem("doska.mode");
        return value === "dev" || value === "content" ? value : null;
    } catch {
        return null;
    }
}

function storedDock() {
    try {
        const value = localStorage.getItem("doska.dock");
        return DOCKS.includes(value) ? value : null;
    } catch {
        return null;
    }
}

function storedPanel() {
    try {
        const value = JSON.parse(localStorage.getItem("doska.panel") || "null");
        if (value && Number.isFinite(value.left) && Number.isFinite(value.top)) {
            return { left: value.left, top: value.top };
        }
    } catch {
        return null;
    }
    return null;
}

function inferDock(position) {
    const pos = position || {};
    const has = (edge) => pos[edge] !== null && pos[edge] !== undefined;
    if (has("top") && !has("bottom")) {
        return "top";
    }
    if (has("right") && !has("left")) {
        return "right";
    }
    if (has("left") && !has("bottom") && !has("top")) {
        return "left";
    }
    return "bottom";
}

function resolveDock(config) {
    if (storedDock()) {
        return storedDock();
    }
    if (DOCKS.includes(config.dock)) {
        return config.dock;
    }
    return inferDock(config.position);
}

function isSkipped(el) {
    return Boolean(el.closest("#doska-toolbar, #doska-highlight, #doska-badge, #doska-depth, a[data-doska-editor], ux-inspector, .sf-toolbar"));
}

const EDITORS = ["cursor", "vscode", "phpstorm", "zed"];
const EDITOR_CHOICES = ["none", "cursor", "vscode", "phpstorm", "zed"];

function chosenEditor(config, stored) {
    if (EDITOR_CHOICES.includes(stored)) {
        return stored;
    }
    const configured = config && config.editor;
    if (EDITOR_CHOICES.includes(configured)) {
        return configured;
    }
    return "none";
}

function storedEditor() {
    try {
        const value = localStorage.getItem("doska.editor");
        return EDITOR_CHOICES.includes(value) ? value : null;
    } catch {
        return null;
    }
}

function editorUrl(config, file, line) {
    const editor = config && config.editor;
    if (!EDITORS.includes(editor) || typeof file !== "string" || file === "") {
        return null;
    }
    const root = String((config && config.root) || "").replace(/\\/g, "/").replace(/\/+$/, "");
    let absolute = file.replace(/\\/g, "/");
    if (!absolute.startsWith("/") && root) {
        absolute = root + "/" + absolute.replace(/^\/+/, "");
    }
    const at = Number.isFinite(line) && line > 0 ? Math.trunc(line) : 1;
    if (editor === "phpstorm") {
        return "phpstorm://open?file=" + encodeURIComponent(absolute) + "&line=" + at;
    }
    if (!absolute.startsWith("/")) {
        absolute = "/" + absolute;
    }
    return editor + "://file" + absolute + ":" + at;
}

// A Twig component frame has a short name (Button, Form:Row) or a PHP class
// in extra. Includes and page templates keep a .twig name. Kirby frames use
// a snippet: or template: prefix.
function isTwigComponent(frame) {
    if (!frame || typeof frame.name !== "string") {
        return false;
    }
    const name = frame.name;
    if (name === "controller" || name.startsWith("block:") || name.startsWith("snippet:") || name.startsWith("template:")) {
        return false;
    }
    const extra = typeof frame.extra === "string" ? frame.extra : "";
    if (extra !== "" && !extra.startsWith("content ") && /\.php:\d+$/.test(extra)) {
        return true;
    }
    return !name.includes(".") && !name.includes("/");
}

// When the clicked tag lives in a component template, the useful file is the
// template that renders that component.
function componentCall(source) {
    const stack = source && Array.isArray(source.stack) ? source.stack : [];
    const file = source && typeof source.file === "string" ? source.file : "";
    if (file === "") {
        return null;
    }
    for (let i = stack.length - 1; i >= 0; i -= 1) {
        const frame = stack[i];
        if (!isTwigComponent(frame) || frame.file !== file) {
            continue;
        }
        const caller = frame.caller;
        if (!caller || typeof caller.file !== "string" || caller.file === "" || caller.file === file) {
            return null;
        }
        const line = Number.isFinite(caller.line) && caller.line > 0 ? Math.trunc(caller.line) : 1;
        const call = { file: caller.file, line };
        if (typeof caller.arguments === "string" && caller.arguments !== "") {
            call.arguments = caller.arguments;
        }
        return call;
    }
    return null;
}

// The component template is the file the clicked tag lives in. The call site
// stays on openTarget. Kirby snippets are not Twig components.
function componentTemplate(source, engine) {
    if (engine === "kirby" || !componentCall(source)) {
        return null;
    }
    const file = source && typeof source.file === "string" ? source.file : "";
    if (file === "") {
        return null;
    }
    const line = source && Number.isFinite(source.line) && source.line > 0 ? Math.trunc(source.line) : 1;
    return { file, line };
}

// The file is already relative to that project's root, or absolute when it
// lives outside it. Symfony templates are templates/ or vendor/. Kirby dev
// files are site/snippets or site/templates. Kirby content mode opens the
// content file named on the frame. A Twig component opens the template that
// uses it.
function openTarget(source, engine, mode) {
    const file = source && typeof source.file === "string" ? source.file : "";
    const line = source && Number.isFinite(source.line) && source.line > 0 ? Math.trunc(source.line) : 1;
    if (engine === "kirby" && mode === "content" && source && Array.isArray(source.stack)) {
        const address = contentAddress(source.stack);
        const match = typeof address === "string" ? /^content\s+(\S+)/.exec(address) : null;
        if (match) {
            return { file: match[1], line: 1 };
        }
    }
    if (engine !== "kirby") {
        const call = componentCall(source);
        if (call) {
            return call;
        }
    }
    return { file, line };
}

// Alt+Shift+I. event.code stays KeyI when Option changes the character.
// DevTools uses Ctrl+Shift+I and Command+Option+I, so those stay free.
function inspectChord(event) {
    if (!event || event.type !== "keydown" || event.repeat) {
        return false;
    }
    if (event.code !== "KeyI" && event.key !== "I" && event.key !== "i") {
        return false;
    }
    if (!event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey) {
        return false;
    }
    return !typingTarget(event);
}

function typingTarget(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const nodes = path.length > 0 ? path : [event.target];
    for (const node of nodes) {
        if (!node || node.nodeType !== 1) {
            continue;
        }
        if (node.isContentEditable) {
            return true;
        }
        const tag = node.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
            return true;
        }
    }
    return false;
}

function classText(el) {
    if (typeof el.className === "string") {
        return el.className;
    }
    if (el.className && typeof el.className.baseVal === "string") {
        return el.className.baseVal;
    }
    return "";
}

function depthLabel(el) {
    const tag = String(el.tagName || "").toLowerCase();
    const classes = classText(el).trim().split(/\s+/).filter(Boolean).slice(0, 4);
    let text = tag;
    if (classes.length > 0) {
        text += "." + classes.join(".");
    }
    if (text.length > 42) {
        return text.slice(0, 41) + "…";
    }
    return text;
}

function depthSize(rect) {
    return Math.round(rect.width) + " × " + Math.round(rect.height);
}

function depthFile(source) {
    if (!source || typeof source.file !== "string" || source.file === "") {
        return "";
    }
    const file = source.file.replace(/\\/g, "/");
    const name = file.split("/").pop() || file;
    const line = Number.isFinite(source.line) && source.line > 0 ? Math.trunc(source.line) : 1;
    return name + ":" + line;
}

function depthTargets(x, y) {
    const list = typeof document.elementsFromPoint === "function" ? document.elementsFromPoint(x, y) : [];
    const seen = new Set();
    const result = [];
    for (const el of list) {
        if (!(el instanceof Element) || seen.has(el) || isSkipped(el)) {
            continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            continue;
        }
        seen.add(el);
        result.push(el);
    }
    return result;
}

function ensureOverlayStyle() {
    if (document.getElementById("doska-overlay-style")) {
        return;
    }
    const style = document.createElement("style");
    style.id = "doska-overlay-style";
    style.textContent = `
#doska-depth { position: fixed; z-index: 2147483647; }
#doska-depth[hidden] { display: none !important; }
#doska-depth {
  min-width: 260px;
  max-width: min(420px, calc(100vw - 16px));
  max-height: min(320px, calc(100vh - 16px));
  overflow: auto;
  margin: 0;
  padding: 4px;
  background: #1c1c1f;
  color: #e4e4e7;
  border: 1px solid #3f3f46;
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  font: 12px/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
#doska-depth [data-depth-row] {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 3px 6px;
  border-radius: 4px;
  cursor: pointer;
}
#doska-depth [data-depth-row][aria-current="true"] { background: #34343a; }
#doska-depth [data-depth-label] {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#doska-depth [data-depth-size] { color: #a1a1aa; flex: none; }
#doska-depth [data-depth-file] {
  color: #a1a1aa;
  flex: none;
  max-width: 46%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#doska-depth [data-depth-open],
#doska-depth [data-depth-template] {
  flex: none;
  border: 0;
  border-radius: 4px;
  background: #3f3f46;
  color: #fff;
  font: 11px/1 ui-sans-serif, system-ui, sans-serif;
  padding: 3px 6px;
  cursor: pointer;
  text-decoration: none;
}
`;
    document.documentElement.append(style);
}

function isVisible(el) {
    if (!(el instanceof Element) || isSkipped(el)) {
        return false;
    }
    if (el.closest("[hidden], [aria-hidden='true']")) {
        return false;
    }
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
        return false;
    }
    if (Number(style.opacity) === 0) {
        return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}

function accessibleName(el, allowText) {
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
        const text = labelledBy.split(/\s+/).map((id) => {
            const node = document.getElementById(id);
            return node ? (node.innerText || "").replace(/\s+/g, " ").trim() : "";
        }).filter(Boolean).join(" ");
        if (text) {
            return text;
        }
    }
    const aria = (el.getAttribute("aria-label") || "").trim();
    if (aria) {
        return aria;
    }
    if (el.labels && el.labels.length) {
        const fromLabels = Array.from(el.labels).map((label) => (label.innerText || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
        if (fromLabels) {
            return fromLabels;
        }
    }
    const wrapping = el.closest("label");
    if (wrapping) {
        const text = (wrapping.innerText || "").replace(/\s+/g, " ").trim();
        if (text) {
            return text;
        }
    }
    if (el.id) {
        const label = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        const text = label ? (label.innerText || "").replace(/\s+/g, " ").trim() : "";
        if (text) {
            return text;
        }
    }
    const title = (el.getAttribute("title") || "").trim();
    if (title) {
        return title;
    }
    const image = el.querySelector && el.querySelector("img[alt]");
    const alt = image ? (image.getAttribute("alt") || "").trim() : "";
    if (alt) {
        return alt;
    }
    if (allowText) {
        return (el.innerText || "").replace(/\s+/g, " ").trim();
    }
    return "";
}

function controlKind(el) {
    const role = el.getAttribute("role");
    if (role === "button" || role === "link") {
        return role === "button" ? "Button" : "Link";
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "a") {
        return "Link";
    }
    if (tag === "button") {
        return "Button";
    }
    if (tag === "select") {
        return "Select";
    }
    if (tag === "textarea") {
        return "Text area";
    }
    return "Input";
}

function parseColor(value) {
    const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(value || "");
    if (!match) {
        return null;
    }
    let alpha = match[4] === undefined ? 1 : Number(match[4].replace("%", ""));
    if (match[4] && match[4].endsWith("%")) {
        alpha /= 100;
    }
    return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: alpha };
}

function composite(over, color) {
    return {
        r: color.r * color.a + over.r * (1 - color.a),
        g: color.g * color.a + over.g * (1 - color.a),
        b: color.b * color.a + over.b * (1 - color.a),
    };
}

function opaqueBackground(el) {
    const layers = [];
    let node = el;
    while (node && node.nodeType === Node.ELEMENT_NODE) {
        const color = parseColor(getComputedStyle(node).backgroundColor);
        if (color && color.a > 0) {
            layers.push(color);
            if (color.a >= 1) {
                break;
            }
        }
        node = node.parentElement;
    }
    let background = { r: 255, g: 255, b: 255 };
    for (let i = layers.length - 1; i >= 0; i -= 1) {
        background = composite(background, layers[i]);
    }
    return background;
}

function channel(value) {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(color) {
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrastRatio(el) {
    const foreground = parseColor(getComputedStyle(el).color);
    if (!foreground) {
        return null;
    }
    const background = opaqueBackground(el);
    const color = foreground.a >= 1 ? foreground : composite(background, foreground);
    const lighter = Math.max(luminance(color), luminance(background));
    const darker = Math.min(luminance(color), luminance(background));
    return (lighter + 0.05) / (darker + 0.05);
}

function issueWhere(el) {
    const source = resolveSource(el);
    if (source.file) {
        return source.file + ":" + source.line;
    }
    return cssPath(el);
}

function scanPage() {
    const issues = [];
    const push = (el, message) => {
        if (issues.length >= 40 || !el) {
            return;
        }
        issues.push({ el, message, where: issueWhere(el), selector: cssPath(el) });
    };

    if (!(document.documentElement.getAttribute("lang") || "").trim()) {
        push(document.documentElement, "The page has no lang attribute.");
    }

    for (const img of document.querySelectorAll("img")) {
        if (isVisible(img) && !img.hasAttribute("alt")) {
            push(img, "Image is missing an alt attribute.");
        }
    }

    for (const el of document.querySelectorAll("a[href], button, [role='button'], [role='link']")) {
        if (!isVisible(el) || accessibleName(el, true)) {
            continue;
        }
        push(el, controlKind(el) + " has no accessible name.");
    }

    for (const el of document.querySelectorAll("input, select, textarea")) {
        const type = (el.getAttribute("type") || "").toLowerCase();
        if (["hidden", "button", "submit", "reset", "image"].includes(type) || !isVisible(el)) {
            continue;
        }
        if (!accessibleName(el, false)) {
            push(el, controlKind(el) + " has no accessible name.");
        }
    }

    const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(isVisible);
    let previous = 0;
    for (const heading of headings) {
        const level = Number(heading.tagName.slice(1));
        if (!accessibleName(heading, true)) {
            push(heading, heading.tagName.toLowerCase() + " is empty.");
        }
        if ((previous === 0 && level > 2) || (previous > 0 && level > previous + 1)) {
            const from = previous === 0 ? 1 : previous;
            push(heading, "Heading skips from h" + from + " to h" + level + ".");
        }
        previous = level;
    }

    for (const el of document.querySelectorAll("[tabindex]")) {
        const value = Number(el.getAttribute("tabindex"));
        if (isVisible(el) && value > 0) {
            push(el, "Positive tabindex (" + value + ").");
        }
    }

    for (const frame of document.querySelectorAll("iframe")) {
        if (isVisible(frame) && !(frame.getAttribute("title") || "").trim()) {
            push(frame, "Frame has no title.");
        }
    }

    const counts = new Map();
    for (const el of document.querySelectorAll("[id]")) {
        if (!el.id || isSkipped(el)) {
            continue;
        }
        counts.set(el.id, (counts.get(el.id) || 0) + 1);
    }
    const reportedIds = new Set();
    for (const el of document.querySelectorAll("[id]")) {
        if (!el.id || isSkipped(el) || reportedIds.has(el.id) || counts.get(el.id) < 2) {
            continue;
        }
        reportedIds.add(el.id);
        push(el, 'Duplicate id "' + el.id + '".');
    }

    // Computed color against the opaque background. Stops after 12 hits.
    let contrastHits = 0;
    let measured = 0;
    const textNodes = document.querySelectorAll("p, span, a, button, label, li, td, th, h1, h2, h3, h4, h5, h6, small, strong, em");
    for (const el of textNodes) {
        if (contrastHits >= 12 || issues.length >= 40 || measured >= 400) {
            break;
        }
        if (!isVisible(el)) {
            continue;
        }
        const ownText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        if (!ownText) {
            continue;
        }
        measured += 1;
        const ratio = contrastRatio(el);
        if (!Number.isFinite(ratio)) {
            continue;
        }
        const style = getComputedStyle(el);
        const size = Number.parseFloat(style.fontSize);
        const bold = Number(style.fontWeight) >= 700;
        const large = size >= 24 || (bold && size >= 18.66);
        const minimum = large ? 3 : 4.5;
        if (ratio < minimum) {
            contrastHits += 1;
            push(el, "Contrast " + ratio.toFixed(2) + ":1 is below " + minimum + ":1.");
        }
    }

    return issues;
}

const MARK = '<svg viewBox="0 0 84 75" width="18" height="18" aria-hidden="true" fill="currentColor"><g transform="matrix(4.166667,0,0,4.166667,0,-4.166667)"><g transform="matrix(1,0,0,1,-2,-2)"><path fill-rule="nonzero" d="M3,3L21,3C21.552,3 22,3.448 22,4L22,20C22,20.552 21.552,21 21,21L3,21C2.448,21 2,20.552 2,20L2,4C2,3.448 2.448,3 3,3ZM4,5L4,19L20,19L20,5L4,5ZM12,15L18,15L18,17L12,17L12,15ZM8.529,6.32C8.706,5.894 9.294,5.894 9.471,6.32L9.724,6.93C10.156,7.973 10.962,8.805 11.975,9.256L12.692,9.575C13.103,9.757 13.103,10.354 12.692,10.537L11.932,10.874C10.944,11.313 10.153,12.116 9.713,13.124L9.467,13.689C9.286,14.103 8.714,14.103 8.533,13.689L8.287,13.124C7.847,12.116 7.056,11.313 6.068,10.874L5.308,10.537C4.897,10.354 4.897,9.757 5.308,9.575L6.025,9.256C7.038,8.805 7.844,7.973 8.276,6.93L8.529,6.32Z"/></g></g></svg>';
const ICON_INSPECT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M13.9093 12.3603L17.0007 20.8537L14.1816 21.8798L11.0902 13.3864L6.91797 16.5422L8.4087 1.63318L19.134 12.0959L13.9093 12.3603Z"></path></svg>';
const ICON_A11Y = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M4 12C4 7.58172 7.58172 4 12 4C16.4183 4 20 7.58172 20 12C20 16.4183 16.4183 20 12 20C7.58172 20 4 16.4183 4 12ZM12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2ZM12 8.5C12.8284 8.5 13.5 7.82843 13.5 7C13.5 6.17157 12.8284 5.5 12 5.5C11.1716 5.5 10.5 6.17157 10.5 7C10.5 7.82843 11.1716 8.5 12 8.5ZM12 9.49988C10.4427 9.49988 8.82151 9.14306 7.37106 8.57129L6.62891 10.4285C7.70479 10.8579 8.8573 11.1468 9.99989 11.3301C9.99989 12.2004 10.0849 13.0939 9.68317 13.8974L8.10546 17.0528L9.89432 17.9472L11.4471 14.8416C11.5518 14.6322 11.7658 14.5 11.9999 14.5C12.234 14.5 12.448 14.6323 12.5527 14.8416L14.1055 17.9472L15.8943 17.0528L14.3166 13.8974C13.9149 13.0939 13.9999 12.2004 13.9999 11.3301C15.1409 11.1471 16.2818 10.8534 17.359 10.4332C17.3843 10.4233 16.6291 8.57118 16.6264 8.57225C15.1728 9.13901 13.5595 9.49988 12 9.49988Z"></path></svg>';
const ICON_GEAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M3.33946 17.0002C2.90721 16.2515 2.58277 15.4702 2.36133 14.6741C3.3338 14.1779 3.99972 13.1668 3.99972 12.0002C3.99972 10.8345 3.3348 9.824 2.36353 9.32741C2.81025 7.71651 3.65857 6.21627 4.86474 4.99001C5.7807 5.58416 6.98935 5.65534 7.99972 5.072C9.01009 4.48866 9.55277 3.40635 9.4962 2.31604C11.1613 1.8846 12.8847 1.90004 14.5031 2.31862C14.4475 3.40806 14.9901 4.48912 15.9997 5.072C17.0101 5.65532 18.2187 5.58416 19.1346 4.99007C19.7133 5.57986 20.2277 6.25151 20.66 7.00021C21.0922 7.7489 21.4167 8.53025 21.6381 9.32628C20.6656 9.82247 19.9997 10.8336 19.9997 12.0002C19.9997 13.166 20.6646 14.1764 21.6359 14.673C21.1892 16.2839 20.3409 17.7841 19.1347 19.0104C18.2187 18.4163 17.0101 18.3451 15.9997 18.9284C14.9893 19.5117 14.4467 20.5941 14.5032 21.6844C12.8382 22.1158 11.1148 22.1004 9.49633 21.6818C9.55191 20.5923 9.00929 19.5113 7.99972 18.9284C6.98938 18.3451 5.78079 18.4162 4.86484 19.0103C4.28617 18.4205 3.77172 17.7489 3.33946 17.0002ZM8.99972 17.1964C10.0911 17.8265 10.8749 18.8227 11.2503 19.9659C11.7486 20.0133 12.2502 20.014 12.7486 19.9675C13.1238 18.8237 13.9078 17.8268 14.9997 17.1964C16.0916 16.5659 17.347 16.3855 18.5252 16.6324C18.8146 16.224 19.0648 15.7892 19.2729 15.334C18.4706 14.4373 17.9997 13.2604 17.9997 12.0002C17.9997 10.74 18.4706 9.5632 19.2729 8.6665C19.1688 8.4405 19.0538 8.21822 18.9279 8.00021C18.802 7.78219 18.667 7.57148 18.5233 7.36842C17.3457 7.61476 16.0911 7.43414 14.9997 6.80405C13.9083 6.17395 13.1246 5.17768 12.7491 4.03455C12.2509 3.98714 11.7492 3.98646 11.2509 4.03292C10.8756 5.17671 10.0916 6.17364 8.99972 6.80405C7.9078 7.43447 6.65245 7.61494 5.47428 7.36803C5.18485 7.77641 4.93463 8.21117 4.72656 8.66637C5.52881 9.56311 5.99972 10.74 5.99972 12.0002C5.99972 13.2604 5.52883 14.4372 4.72656 15.3339C4.83067 15.5599 4.94564 15.7822 5.07152 16.0002C5.19739 16.2182 5.3324 16.4289 5.47612 16.632C6.65377 16.3857 7.90838 16.5663 8.99972 17.1964ZM11.9997 15.0002C10.3429 15.0002 8.99972 13.6571 8.99972 12.0002C8.99972 10.3434 10.3429 9.00021 11.9997 9.00021C13.6566 9.00021 14.9997 10.3434 14.9997 12.0002C14.9997 13.6571 13.6566 15.0002 11.9997 15.0002ZM11.9997 13.0002C12.552 13.0002 12.9997 12.5525 12.9997 12.0002C12.9997 11.4479 12.552 11.0002 11.9997 11.0002C11.4474 11.0002 10.9997 11.4479 10.9997 12.0002C10.9997 12.5525 11.4474 13.0002 11.9997 13.0002Z"></path></svg>';
const ICON_NOTES = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M17 2V4H20.0066C20.5552 4 21 4.44495 21 4.9934V21.0066C21 21.5552 20.5551 22 20.0066 22H3.9934C3.44476 22 3 21.5551 3 21.0066V4.9934C3 4.44476 3.44495 4 3.9934 4H7V2H17ZM7 6H5V20H19V6H17V8H7V6ZM9 16V18H7V16H9ZM9 13V15H7V13H9ZM9 10V12H7V10H9ZM15 4H9V6H15V4Z"></path></svg>';
const ICON_GRIP = '<svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.25"/><circle cx="9" cy="3" r="1.25"/><circle cx="3" cy="9" r="1.25"/><circle cx="9" cy="9" r="1.25"/><circle cx="3" cy="15" r="1.25"/><circle cx="9" cy="15" r="1.25"/></g></svg>';
const ICON_COPY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M12.5 3.5v5.2a2 2 0 0 1-2 2H4.5"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M6.6 8.2 4.2 10.7l2.4 2.6"/></svg>';
const ICON_DEV = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M24 12L18.3431 17.6569L16.9289 16.2426L21.1716 12L16.9289 7.75736L18.3431 6.34315L24 12ZM2.82843 12L7.07107 16.2426L5.65685 17.6569L0 12L5.65685 6.34315L7.07107 7.75736L2.82843 12ZM9.78845 21H7.66009L14.2116 3H16.3399L9.78845 21Z"></path></svg>';
const ICON_CONTENT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M8 8V16H16V8H8ZM6 6H18V18H6V6ZM6 2H8V5H6V2ZM6 19H8V22H6V19ZM2 6H5V8H2V6ZM2 16H5V18H2V16ZM19 6H22V8H19V6ZM19 16H22V18H19V16ZM16 2H18V5H16V2ZM16 19H18V22H16V19Z"></path></svg>';
const ICON_HELP = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM11 15V17H13V15H11ZM13 13.3551C14.4457 12.9248 15.5 11.5855 15.5 10C15.5 7.79086 13.7091 6 11.5 6C9.83815 6 8.41914 7.03342 7.87497 8.49926L9.73809 9.17157C10.0103 8.43863 10.6972 8 11.5 8C12.6046 8 13.5 8.89543 13.5 10C13.5 10.9677 12.8212 11.7785 11.913 11.9642L11.5 12.042V14H13V13.3551Z"></path></svg>';

class DoskaToolbar extends HTMLElement {
    constructor() {
        super();
        this.inspecting = false;
        this.meta = false;
        this.tool = null;
        this.chips = [];
        this.config = {};
        this.dock = "bottom";
        this.mode = "dev";
        this.panelPos = null;
        this.panelDragged = false;
        this.pinnedIssue = null;
        this.drag = null;
        this.issues = [];
        this.notes = [];
        this.noteFilter = [];
        this.noteId = null;
        this.noteDeleteConfirm = false;
        this.noteDeleting = false;
        this.noteSelect = false;
        this.noteSelected = [];
        this.noteListConfirm = null;
        this.notesTimer = null;
        this.notesRequest = 0;
        this.notesJson = "";
        this.notesError = false;
        this.pendingJump = null;
        this.pendingJumpIndex = 0;
        this.sending = false;
        this.onMove = null;
        this.onClick = null;
        this.onPointerDown = null;
        this.onContextMenu = null;
        this.onKey = null;
        this.onReflow = null;
        this.depthOpen = false;
        this.depthItems = [];
        this.depthIndex = 0;
        this.suppressClick = false;
        this.hoverEl = null;
        this.editorChoice = null;
    }

    connectedCallback() {
        this.config = readConfig(this);
        this.editorChoice = storedEditor();
        this.dock = resolveDock(this.config);
        this.mode = storedMode() || "dev";
        this.panelPos = storedPanel();
        this.panelDragged = this.panelPos !== null;
        if (!this.highlight || !this.highlight.isConnected) {
            this.attachOverlays();
        }
        if (!this.shadowRoot) {
            const shadow = this.attachShadow({ mode: "open" });
            shadow.innerHTML = this.markup();
            this.bind(shadow);
        }
        this.applyDock();
        const open = this.shadowRoot.querySelector(".panel.open");
        if (open) {
            if (this.panelDragged && this.panelPos) {
                this.restorePanel();
            } else {
                this.anchor();
            }
        }
        this.attachPageListeners();
        this.refreshPageConfig();
        const jump = this.takeJump();
        this.restoreDraft(Boolean(jump.id));
        if (jump.id) {
            this.pendingJump = jump.id;
            this.pendingJumpIndex = jump.index;
            this.setTool("notes");
        } else if (this.tool === "notes") {
            this.startNotesPoll();
        }
    }

    disconnectedCallback() {
        this.saveDraft();
        this.stopNotesPoll();
        this.detachPageListeners();
        this.closeDepth();
        this.highlight?.remove();
        this.badge?.remove();
        this.depth?.remove();
        this.highlight = null;
        this.badge = null;
        this.depth = null;
    }

    bind(shadow) {
        this.editor = shadow.querySelector("[data-editor]");
        this.placeholder = shadow.querySelector("[data-placeholder]");
        this.copyLabel = shadow.querySelector("[data-copy-label]");
        this.sendLabel = shadow.querySelector("[data-send-label]");
        this.findingsLabel = shadow.querySelector("[data-findings-label]");
        shadow.addEventListener("click", (event) => this.onShadowClick(event));
        shadow.addEventListener("pointerdown", (event) => this.gripDown(event));
        shadow.addEventListener("pointermove", (event) => this.gripMove(event));
        shadow.addEventListener("pointerup", (event) => this.gripUp(event));
        shadow.addEventListener("pointercancel", (event) => this.gripUp(event));
        this.editor.addEventListener("input", () => {
            this.syncPlaceholder();
            this.noteChanged();
            this.keepCaret();
            this.saveDraft();
        });
    }

    attachPageListeners() {
        this.detachPageListeners();
        this.onMove = (event) => this.hover(event);
        this.onClick = (event) => this.pick(event);
        this.onPointerDown = (event) => this.pointerDown(event);
        this.onContextMenu = (event) => this.depthMenu(event);
        this.onKey = (event) => this.key(event);
        this.onReflow = () => {
            this.reflowPin();
            this.limitPanel(this.shadowRoot?.querySelector(".panel.open"));
            if (this.depthOpen) {
                this.focusDepth(this.depthIndex);
            }
        };
        document.addEventListener("mousemove", this.onMove, true);
        document.addEventListener("click", this.onClick, true);
        document.addEventListener("pointerdown", this.onPointerDown, true);
        document.addEventListener("contextmenu", this.onContextMenu, true);
        document.addEventListener("keydown", this.onKey, true);
        document.addEventListener("keyup", this.onKey, true);
        window.addEventListener("scroll", this.onReflow, true);
        window.addEventListener("resize", this.onReflow);
        this.onPageHide = () => this.saveDraft();
        this.onTurboLoad = () => this.refreshPageConfig();
        window.addEventListener("pagehide", this.onPageHide);
        document.addEventListener("turbo:before-visit", this.onPageHide);
        document.addEventListener("turbo:load", this.onTurboLoad);
    }

    detachPageListeners() {
        if (this.onPageHide) {
            window.removeEventListener("pagehide", this.onPageHide);
            document.removeEventListener("turbo:before-visit", this.onPageHide);
            this.onPageHide = null;
        }
        if (this.onTurboLoad) {
            document.removeEventListener("turbo:load", this.onTurboLoad);
            this.onTurboLoad = null;
        }
        if (!this.onMove) {
            return;
        }
        document.removeEventListener("mousemove", this.onMove, true);
        document.removeEventListener("click", this.onClick, true);
        document.removeEventListener("pointerdown", this.onPointerDown, true);
        document.removeEventListener("contextmenu", this.onContextMenu, true);
        document.removeEventListener("keydown", this.onKey, true);
        document.removeEventListener("keyup", this.onKey, true);
        window.removeEventListener("scroll", this.onReflow, true);
        window.removeEventListener("resize", this.onReflow);
        this.onMove = null;
        this.onClick = null;
        this.onPointerDown = null;
        this.onContextMenu = null;
    }

    attachOverlays() {
        this.highlight = document.createElement("div");
        this.badge = document.createElement("div");
        this.highlight.id = "doska-highlight";
        this.badge.id = "doska-badge";
        Object.assign(this.highlight.style, {
            position: "fixed",
            pointerEvents: "none",
            zIndex: "2147483645",
            border: "1px dashed #2563eb",
            background: "rgba(37, 99, 235, 0.12)",
            display: "none",
            boxSizing: "border-box",
        });
        Object.assign(this.badge.style, {
            position: "fixed",
            pointerEvents: "none",
            zIndex: "2147483645",
            background: "#2563eb",
            color: "#fff",
            font: "12px/16px ui-sans-serif, system-ui, sans-serif",
            padding: "0 6px",
            display: "none",
            maxWidth: "320px",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
        });
        this.depth = document.createElement("div");
        this.depth.id = "doska-depth";
        this.depth.hidden = true;
        this.depth.setAttribute("role", "menu");
        this.depth.setAttribute("aria-label", "Elements at the pointer");
        ensureOverlayStyle();
        document.documentElement.append(this.highlight, this.badge, this.depth);
    }

    markup() {
        return `
<style>
  :host {
    all: initial;
    position: fixed;
    z-index: 2147483646;
    display: block;
    width: max-content;
    font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #f4f4f5;
    color-scheme: dark;
  }
  :host, :host *, :host *::before, :host *::after { box-sizing: border-box; }
  button { font: inherit; color: inherit; background: transparent; border: 0; padding: 0; }
  .bar {
    display: flex;
    align-items: center;
    width: max-content;
    padding: 4px;
    gap: 2px;
    background: #1c1c20;
    border: 1px solid rgba(255, 255, 255, .08);
    border-radius: 12px;
    box-shadow: 0 10px 30px rgba(0, 0, 0, .35);
    user-select: none;
  }
  .bar.vertical { flex-direction: column; }
  .mark, .tool {
    position: relative;
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    flex: none;
    border-radius: 8px;
    color: #e7e7ea;
  }
  .tool { cursor: pointer; }
  .tool[hidden] { display: none; }
  .tool:hover { background: #2a2a30; }
  .tool[aria-pressed="true"] { background: #34343c; color: #fff; }
  .tool::after {
    content: attr(data-tip);
    position: absolute;
    z-index: 3;
    left: 50%;
    bottom: calc(100% + 8px);
    transform: translateX(-50%);
    padding: 4px 8px;
    border-radius: 6px;
    background: #0c0c0e;
    border: 1px solid rgba(255, 255, 255, .12);
    color: #f4f4f5;
    font-size: 12px;
    line-height: 1.3;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity .12s ease;
  }
  .tool:hover::after,
  .tool:focus-visible::after {
    opacity: 1;
    transition-delay: .35s;
  }
  :host([data-dock="top"]) .tool::after {
    top: calc(100% + 8px);
    bottom: auto;
  }
  :host([data-dock="left"]) .tool::after {
    left: calc(100% + 8px);
    top: 50%;
    bottom: auto;
    transform: translateY(-50%);
  }
  :host([data-dock="right"]) .tool::after {
    left: auto;
    right: calc(100% + 8px);
    top: 50%;
    bottom: auto;
    transform: translateY(-50%);
  }
  .panel {
    position: absolute;
    display: none;
    max-width: calc(100vw - 16px);
    background: #1c1c20;
    border: 1px solid rgba(255, 255, 255, .08);
    border-radius: 12px;
    box-shadow: 0 16px 40px rgba(0, 0, 0, .42);
    color: #f4f4f5;
  }
  .panel.open {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .panel[data-panel="composer"],
  .panel[data-panel="a11y"] { width: 420px; }
  .panel[data-panel="notes"] { width: 360px; }
  .panel[data-panel="settings"] { width: 260px; }
  .panel[data-panel="help"] { width: 300px; }
  .wrap { position: relative; min-height: 0; overflow: auto; padding: 14px 16px 6px; }
  .editor { min-height: 52px; outline: none; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; }
  .placeholder {
    position: absolute;
    left: 16px;
    top: 14px;
    right: 16px;
    color: #a1a1aa;
    pointer-events: none;
    font-size: 14px;
  }
  .footer { display: flex; align-items: center; gap: 8px; flex: none; padding: 8px 10px 10px; }
  .grip {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border: 1px solid #3f3f46;
    border-radius: 8px;
    color: #a1a1aa;
    cursor: grab;
    flex: none;
  }
  .grip:active { cursor: grabbing; }
  .spacer { flex: 1; }
  .discard { cursor: pointer; padding: 6px 8px; color: #e4e4e7; }
  .discard:hover { color: #fff; }
  .copy, .findings {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border-radius: 8px;
    padding: 7px 12px;
    cursor: pointer;
  }
  .copy { background: #3b82f6; color: #fff; font-weight: 500; }
  .copy:hover { background: #2563eb; }
  .send {
    display: inline-flex;
    align-items: center;
    border-radius: 8px;
    padding: 7px 12px;
    cursor: pointer;
    color: #e4e4e7;
    border: 1px solid #3f3f46;
    font-weight: 500;
  }
  .send:hover { background: #2a2a30; }
  .findings { background: transparent; color: #e4e4e7; border: 1px solid #3f3f46; }
  .findings:hover { background: #2a2a30; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    margin: 0 2px;
    padding: 0 6px;
    background: #2a2a32;
    border: 1px solid #45454f;
    border-radius: 6px;
    font-size: 12px;
    line-height: 20px;
    vertical-align: baseline;
    cursor: pointer;
    color: #f4f4f5;
  }
  .chip span:last-child { color: #a1a1aa; }
  .head { display: flex; align-items: center; gap: 8px; flex: none; padding: 12px 14px 0; flex-wrap: wrap; }
  .title { font-weight: 600; }
  .count { color: #a1a1aa; font-size: 12px; }
  .issues {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    max-height: 280px;
    overflow: auto;
    padding: 8px;
  }
  .issue {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    text-align: left;
    padding: 8px;
    border-radius: 8px;
    cursor: pointer;
  }
  .issue:hover, .issue.active { background: #2a2a30; }
  .issue strong { font-weight: 600; }
  .issue span { color: #a1a1aa; font-size: 12px; }
  .empty { margin: 0; padding: 12px 6px; color: #a1a1aa; }
  .docks {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    grid-template-areas: ". top ." "left bottom right";
    gap: 8px;
    padding: 12px;
  }
  .dock { border: 1px solid #3f3f46; background: #232328; border-radius: 8px; padding: 10px 8px; cursor: pointer; }
  .dock:hover { background: #2a2a30; }
  .dock[aria-pressed="true"] { border-color: #3b82f6; background: #1d3d66; }
  .dock[data-dock="top"] { grid-area: top; }
  .dock[data-dock="left"] { grid-area: left; }
  .dock[data-dock="bottom"] { grid-area: bottom; }
  .dock[data-dock="right"] { grid-area: right; }
  .editors { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
  .editor-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .editor-grid button { border: 1px solid #3f3f46; background: #232328; border-radius: 8px; padding: 8px; cursor: pointer; }
  .editor-grid button:hover { background: #2a2a30; }
  .editor-grid button[aria-pressed="true"] { border-color: #3b82f6; background: #1d3d66; }
  .hint { margin: 0; color: #a1a1aa; font-size: 12px; line-height: 1.4; }
  .note-filters { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; }
  .note-filter, .note-back {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 999px;
    cursor: pointer;
    color: #a1a1aa;
    font-size: 12px;
  }
  .note-filter:hover, .note-back:hover { background: #2a2a30; color: #fff; }
  .note-filter[aria-pressed="true"] { background: #2a2a30; color: #fff; }
  .note-dot { width: 8px; height: 8px; border-radius: 99px; background: #71717a; }
  .note-dot[data-status="pending"] { background: #3b82f6; }
  .note-dot[data-status="acknowledged"] { background: #f59e0b; }
  .note-dot[data-status="resolved"] { background: #22c55e; }
  .notes {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    min-height: 0;
    max-height: 360px;
    overflow: auto;
    padding: 8px;
  }
  .note-card, .note-loc {
    display: grid;
    gap: 4px;
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    border-radius: 8px;
    background: #232328;
    border-left: 3px solid #71717a;
    cursor: pointer;
  }
  .note-card[data-status="pending"], .note-loc[data-status="pending"] { border-left-color: #3b82f6; }
  .note-card[data-status="acknowledged"], .note-loc[data-status="acknowledged"] { border-left-color: #f59e0b; }
  .note-card[data-status="resolved"], .note-loc[data-status="resolved"] { border-left-color: #22c55e; }
  .note-card:hover, .note-loc:hover { background: #2a2a30; }
  .note-top { display: flex; align-items: center; gap: 6px; font-size: 12px; }
  .note-label { font-weight: 600; }
  .note-label[data-status="pending"] { color: #93c5fd; }
  .note-label[data-status="acknowledged"] { color: #fbbf24; }
  .note-label[data-status="resolved"] { color: #4ade80; }
  .note-label[data-status="dismissed"] { color: #a1a1aa; }
  .note-time { margin-left: auto; color: #a1a1aa; }
  .note-foot, .note-meta { color: #a1a1aa; font-size: 12px; }
  .note-reply { padding: 8px 10px; border-radius: 8px; background: #232328; }
  .note-reply span { display: block; margin-top: 4px; color: #a1a1aa; font-size: 12px; }
  .note-card, .note-loc, .note-reply, .note-comment { overflow-wrap: anywhere; min-width: 0; }
  .note-comment { margin: 0; white-space: pre-wrap; }
  .note-actions { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; justify-content: flex-end; }
  .note-cancel[aria-pressed="true"] { color: #fff; background: #2a2a30; border-radius: 6px; }
  .note-delete, .note-cancel { cursor: pointer; padding: 6px 8px; }
  .note-delete { color: #fca5a5; }
  .note-delete:hover { color: #fecaca; }
  .note-delete:disabled { opacity: 0.6; cursor: default; }
  .note-cancel { color: #e4e4e7; }
  .note-cancel:hover { color: #fff; }
  .note-confirm { color: #a1a1aa; font-size: 12px; }
  .note-row { display: flex; align-items: center; gap: 6px; }
  .note-row .note-card { flex: 1; }
  .note-check { flex: none; width: 16px; height: 16px; accent-color: #3b82f6; }
  .help { display: flex; flex-direction: column; gap: 8px; padding: 8px 14px 14px; color: #d4d4d8; font-size: 13px; line-height: 1.4; }
  .help p { margin: 0; }
</style>
<div class="panel" data-panel="composer">
  <div class="wrap">
    <div class="placeholder" data-placeholder>Point to elements and describe changes</div>
    <div class="editor" data-editor contenteditable="true" role="textbox" aria-multiline="true" aria-label="Prompt"></div>
  </div>
  <div class="footer">
    <button type="button" class="grip" data-grip aria-label="Drag prompt">${ICON_GRIP}</button>
    <span class="spacer"></span>
    <button type="button" class="discard" data-discard>Discard</button>
    <button type="button" class="send" data-send><span data-send-label>Add</span></button>
    <button type="button" class="copy" data-copy>${ICON_COPY}<span data-copy-label>Copy prompt</span></button>
  </div>
</div>
<div class="panel" data-panel="a11y">
  <div class="head">
    <span class="title">Accessibility</span>
    <span class="count" data-count></span>
  </div>
  <div class="issues" data-issues></div>
  <div class="footer">
    <button type="button" class="grip" data-grip aria-label="Drag accessibility panel">${ICON_GRIP}</button>
    <span class="spacer"></span>
    <button type="button" class="findings" data-findings><span data-findings-label>Copy findings</span></button>
  </div>
</div>
<div class="panel" data-panel="notes">
  <div class="head">
    <span class="title">Notes</span>
    <span class="note-filters" data-note-filters></span>
  </div>
  <div class="notes" data-notes></div>
  <div class="footer">
    <button type="button" class="grip" data-grip aria-label="Drag notes panel">${ICON_GRIP}</button>
    <span class="note-actions" data-note-actions></span>
  </div>
</div>
<div class="panel" data-panel="settings">
  <div class="head"><span class="title">Position</span></div>
  <div class="docks">
    <button type="button" class="dock" data-dock="top">Top</button>
    <button type="button" class="dock" data-dock="left">Left</button>
    <button type="button" class="dock" data-dock="bottom">Bottom</button>
    <button type="button" class="dock" data-dock="right">Right</button>
  </div>
  <div class="head"><span class="title">Editor</span></div>
  <div class="editors">
    <div class="editor-grid">
      <button type="button" data-editor-choice="none">None</button>
      <button type="button" data-editor-choice="cursor">Cursor</button>
      <button type="button" data-editor-choice="vscode">VS Code</button>
      <button type="button" data-editor-choice="phpstorm">PhpStorm</button>
      <button type="button" data-editor-choice="zed">Zed</button>
    </div>
    <p class="hint">None keeps the file in the prompt. The others open it at the line.</p>
  </div>
  <div class="footer">
    <button type="button" class="grip" data-grip aria-label="Drag position panel">${ICON_GRIP}</button>
  </div>
</div>
<div class="panel" data-panel="help">
  <div class="head"><span class="title">Help</span></div>
  <div class="help">
    <p>Click Inspect, then an element. Write the change and Add or Copy.</p>
    <p>Changing pages keeps the prompt. A link click follows the link instead of selecting it. Each chip keeps the page it came from.</p>
    <p>Right-click lists the elements under the pointer. Arrow keys move, and Enter adds one.</p>
    <p>With Inspect on, hold Command (Ctrl) and click an element to open its file. A Twig component opens the template that uses it. Option-click (Alt), or Template in the element list, opens the component template. On Kirby, Dev opens the PHP file and Content opens the content file. Choose the editor under Position.</p>
    <p>Notes stores what you add. Select marks notes, then Delete removes them. Delete all removes every note.</p>
    <p>Alt+Shift+I starts or stops Inspect. Escape closes the open panel.</p>
  </div>
  <div class="footer">
    <button type="button" class="grip" data-grip aria-label="Drag help panel">${ICON_GRIP}</button>
  </div>
</div>
<div class="bar">
  <span class="mark" title="Doska">${MARK}</span>
  <button type="button" class="tool" data-tool="inspect" data-tip="Inspect · Alt+Shift+I" aria-keyshortcuts="Alt+Shift+I" aria-pressed="false" aria-label="Inspect">${ICON_INSPECT}</button>
  <button type="button" class="tool" data-tool="a11y" data-tip="Accessibility" aria-pressed="false" aria-label="Accessibility">${ICON_A11Y}</button>
  <button type="button" class="tool" data-tool="notes" data-tip="Notes" aria-pressed="false" aria-label="Notes">${ICON_NOTES}</button>
  <button type="button" class="tool" data-mode-toggle hidden data-tip="Dev" aria-label="Dev">${ICON_DEV}</button>
  <button type="button" class="tool" data-tool="settings" data-tip="Position" aria-pressed="false" aria-label="Position">${ICON_GEAR}</button>
  <button type="button" class="tool" data-tool="help" data-tip="Help" aria-pressed="false" aria-label="Help">${ICON_HELP}</button>
</div>`;
    }

    applyDock() {
        const pos = this.config.position || {};
        const inset = (edge, fallback) => {
            const value = pos[edge];
            return value === null || value === undefined ? fallback : Number(value);
        };
        this.style.position = "fixed";
        this.style.zIndex = "2147483646";
        this.style.width = "max-content";
        this.style.maxWidth = "none";
        this.style.margin = "0";
        this.style.transform = "none";
        this.style.filter = "none";
        this.style.overflow = "visible";
        this.style.top = "auto";
        this.style.right = "auto";
        this.style.bottom = "auto";
        this.style.left = "auto";
        if (this.dock === "top") {
            this.style.top = inset("top", 16) + "px";
            this.style.left = inset("left", 16) + "px";
        } else if (this.dock === "right") {
            this.style.right = inset("right", 16) + "px";
            this.style.bottom = inset("bottom", 56) + "px";
        } else if (this.dock === "left") {
            this.style.left = inset("left", 16) + "px";
            this.style.bottom = inset("bottom", 56) + "px";
        } else {
            this.style.bottom = inset("bottom", 52) + "px";
            this.style.left = inset("left", 16) + "px";
        }
        this.dataset.dock = this.dock;
        this.shadowRoot.querySelector(".bar").classList.toggle("vertical", this.dock === "left" || this.dock === "right");
        this.paintDocks();
        this.paintEditors();
        this.paintModes();
    }

    editorConfig() {
        const config = this.config || {};
        return { ...config, editor: chosenEditor(config, this.editorChoice) };
    }

    paintModes() {
        const button = this.shadowRoot?.querySelector("[data-mode-toggle]");
        if (!button) {
            return;
        }
        const kirby = this.config.engine === "kirby";
        button.hidden = !kirby;
        if (!kirby) {
            return;
        }
        const content = this.mode === "content";
        button.innerHTML = content ? ICON_CONTENT : ICON_DEV;
        const label = content ? "Content" : "Dev";
        button.dataset.tip = label;
        button.setAttribute("aria-label", label);
    }

    setMode(mode) {
        if (mode !== "dev" && mode !== "content") {
            return;
        }
        this.mode = mode;
        try {
            localStorage.setItem("doska.mode", mode);
        } catch {
            // Private mode keeps the choice for this page only.
        }
        this.paintModes();
    }

    toggleMode() {
        this.setMode(this.mode === "content" ? "dev" : "content");
    }

    paintDocks() {
        if (!this.shadowRoot) {
            return;
        }
        for (const button of this.shadowRoot.querySelectorAll("[data-dock]")) {
            button.setAttribute("aria-pressed", button.dataset.dock === this.dock ? "true" : "false");
        }
    }

    paintEditors() {
        if (!this.shadowRoot) {
            return;
        }
        const current = chosenEditor(this.config, this.editorChoice);
        for (const button of this.shadowRoot.querySelectorAll("[data-editor-choice]")) {
            button.setAttribute("aria-pressed", button.dataset.editorChoice === current ? "true" : "false");
        }
    }

    setEditor(editor) {
        if (!EDITOR_CHOICES.includes(editor)) {
            return;
        }
        this.editorChoice = editor;
        try {
            localStorage.setItem("doska.editor", editor);
        } catch {
            // Private mode keeps the choice for this page only.
        }
        this.paintEditors();
        if (this.hoverEl && this.hoverEl.isConnected && this.inspecting && !this.depthOpen) {
            this.paintTarget(this.hoverEl, this.meta);
        }
    }

    setDock(dock) {
        if (!DOCKS.includes(dock)) {
            return;
        }
        this.dock = dock;
        this.panelPos = null;
        this.panelDragged = false;
        try {
            localStorage.setItem("doska.dock", dock);
            localStorage.removeItem("doska.panel");
        } catch {
            // Private mode keeps the choice for this page only.
        }
        this.applyDock();
        if (this.shadowRoot.querySelector(".panel.open")) {
            this.anchor();
        }
    }

    showPanel(name) {
        let open = null;
        for (const panel of this.shadowRoot.querySelectorAll(".panel")) {
            const on = panel.dataset.panel === name;
            panel.classList.toggle("open", on);
            if (on) {
                open = panel;
            }
        }
        if (!open) {
            return;
        }
        open.style.visibility = "hidden";
        if (this.panelDragged && this.panelPos) {
            this.restorePanel();
        } else {
            this.anchor();
        }
        open.style.visibility = "";
    }

    growsUp() {
        return this.dock !== "top";
    }

    anchor() {
        const bar = this.shadowRoot.querySelector(".bar");
        const panel = this.shadowRoot.querySelector(".panel.open");
        if (!panel) {
            return;
        }
        const gap = 8;
        if (this.dock === "bottom") {
            this.place(0, null, bar.offsetHeight + gap);
        } else if (this.dock === "top") {
            this.place(0, bar.offsetHeight + gap, null);
        } else if (this.dock === "left") {
            this.place(bar.offsetWidth + gap, null, 0);
        } else {
            this.place(-(panel.offsetWidth + gap), null, 0);
        }
    }

    restorePanel() {
        const pos = this.panelPos;
        const panel = this.shadowRoot.querySelector(".panel.open");
        if (!pos || !panel) {
            return;
        }
        if (typeof pos.bottom === "number") {
            this.place(pos.left, null, pos.bottom);
            return;
        }
        if (this.growsUp()) {
            const bottom = this.offsetHeight - pos.top - panel.offsetHeight;
            this.place(pos.left, null, bottom);
            return;
        }
        this.place(pos.left, pos.top, null);
    }

    place(left, top, bottom) {
        const panels = [...this.shadowRoot.querySelectorAll(".panel")];
        const open = this.shadowRoot.querySelector(".panel.open");
        const edge = bottom == null ? "top" : "bottom";
        let x = left;
        let y = edge === "bottom" ? bottom : top;
        const apply = () => {
            for (const panel of panels) {
                panel.style.left = x + "px";
                if (edge === "bottom") {
                    panel.style.top = "auto";
                    panel.style.bottom = y + "px";
                } else {
                    panel.style.bottom = "auto";
                    panel.style.top = y + "px";
                }
            }
        };
        apply();
        this.limitPanel(open);
        if (open) {
            const rect = open.getBoundingClientRect();
            const margin = 8;
            if (rect.width > 0 && rect.height > 0) {
                if (rect.left < margin) {
                    x += margin - rect.left;
                } else if (rect.right > window.innerWidth - margin) {
                    x += window.innerWidth - margin - rect.right;
                }
                if (edge === "top") {
                    if (rect.top < margin) {
                        y += margin - rect.top;
                    } else if (rect.bottom > window.innerHeight - margin) {
                        y += window.innerHeight - margin - rect.bottom;
                    }
                } else if (rect.bottom > window.innerHeight - margin) {
                    y += rect.bottom - (window.innerHeight - margin);
                }
            }
        }
        if (x !== left || y !== (edge === "bottom" ? bottom : top)) {
            apply();
            this.limitPanel(open);
        }
        this.panelPos = edge === "bottom" ? { left: x, bottom: y } : { left: x, top: y };
    }

    limitPanel(panel) {
        if (!panel) {
            return;
        }
        const rect = panel.getBoundingClientRect();
        if (rect.height === 0) {
            return;
        }
        const margin = 8;
        const up = panel.style.top === "auto";
        const available = up ? rect.bottom - margin : window.innerHeight - rect.top - margin;
        panel.style.maxHeight = Math.max(160, Math.floor(available)) + "px";
    }

    editorSelection() {
        const root = this.editor?.getRootNode();
        const shadow = root && typeof root.getSelection === "function" ? root.getSelection() : null;
        if (shadow && shadow.rangeCount > 0) {
            const anchor = shadow.anchorNode;
            if (anchor === this.editor || this.editor.contains(anchor)) {
                return shadow;
            }
        }
        return window.getSelection();
    }

    keepCaret() {
        const wrap = this.editor?.parentElement;
        const selection = this.editorSelection();
        const anchor = selection?.anchorNode;
        if (!wrap || !selection || selection.rangeCount === 0 || (anchor !== this.editor && !this.editor.contains(anchor))) {
            return;
        }
        const range = selection.getRangeAt(0).cloneRange();
        range.collapse(false);
        const rect = range.getClientRects()[0];
        if (!rect) {
            return;
        }
        const box = wrap.getBoundingClientRect();
        if (rect.bottom > box.bottom - 4) {
            wrap.scrollTop += rect.bottom - box.bottom + 12;
        } else if (rect.top < box.top + 4) {
            wrap.scrollTop -= box.top - rect.top + 12;
        }
    }

    setTool(next) {
        const tool = next && this.tool === next ? null : next;
        this.tool = tool;
        this.inspecting = tool === "inspect";
        this.pinnedIssue = null;
        if (!this.inspecting) {
            this.closeDepth();
            this.hideOverlay();
        }
        document.documentElement.style.cursor = this.inspecting ? "crosshair" : "";
        this.style.cursor = this.inspecting ? "default" : "";
        for (const name of ["inspect", "a11y", "notes", "settings", "help"]) {
            this.shadowRoot.querySelector('[data-tool="' + name + '"]').setAttribute("aria-pressed", tool === name ? "true" : "false");
        }
        if (tool === "a11y") {
            this.runScan();
        }
        if (tool === "notes") {
            this.startNotesPoll();
        } else {
            this.stopNotesPoll();
            this.noteSelect = false;
            this.noteSelected = [];
            this.noteListConfirm = null;
            this.noteDeleteConfirm = false;
        }
        this.showPanel(tool ? PANEL_FOR_TOOL[tool] : null);
        if (tool === "inspect" && this.editor) {
            this.editor.focus();
        }
        this.saveDraft();
    }

    onShadowClick(event) {
        const raw = event.target instanceof Element ? event.target : event.target.parentElement;
        if (!raw) {
            return;
        }
        const check = raw.closest("input[data-note-check]");
        if (check) {
            this.setNoteSelected(check.dataset.noteCheck, check.checked);
            return;
        }
        const button = raw.closest("button");
        if (!button || button.hasAttribute("data-grip") || button.dataset.chip) {
            return;
        }
        if (button.dataset.tool) {
            this.setTool(button.dataset.tool);
        } else if (button.hasAttribute("data-discard")) {
            this.discard();
        } else if (button.hasAttribute("data-send")) {
            this.send();
        } else if (button.hasAttribute("data-copy")) {
            this.copy();
        } else if (button.hasAttribute("data-findings")) {
            this.copyFindings();
        } else if (button.dataset.dock) {
            this.setDock(button.dataset.dock);
        } else if (button.dataset.editorChoice) {
            this.setEditor(button.dataset.editorChoice);
        } else if (button.hasAttribute("data-mode-toggle")) {
            this.toggleMode();
        } else if (button.dataset.issue !== undefined) {
            this.showIssue(Number(button.dataset.issue));
        } else if (button.hasAttribute("data-note-delete-confirm")) {
            this.deleteNote();
        } else if (button.hasAttribute("data-note-delete-cancel")) {
            this.noteDeleteConfirm = false;
            this.renderNotes();
        } else if (button.hasAttribute("data-note-delete")) {
            this.noteDeleteConfirm = true;
            this.renderNotes();
        } else if (button.hasAttribute("data-note-list-confirm")) {
            this.confirmListDelete();
        } else if (button.hasAttribute("data-note-list-cancel")) {
            this.noteListConfirm = null;
            this.renderNotes();
        } else if (button.hasAttribute("data-note-select")) {
            this.noteSelect = !this.noteSelect;
            this.noteListConfirm = null;
            if (!this.noteSelect) {
                this.noteSelected = [];
            }
            this.renderNotes();
        } else if (button.hasAttribute("data-note-select-all")) {
            this.toggleSelectVisible();
        } else if (button.hasAttribute("data-note-delete-all")) {
            this.noteListConfirm = "all";
            this.renderNotes();
        } else if (button.hasAttribute("data-note-delete-selected")) {
            if (this.noteSelected.length > 0) {
                this.noteListConfirm = "selected";
                this.renderNotes();
            }
        } else if (button.dataset.noteFilter) {
            this.toggleNoteFilter(button.dataset.noteFilter);
        } else if (button.dataset.noteId) {
            if (this.noteSelect) {
                const id = button.dataset.noteId;
                const on = !this.noteSelected.includes(id);
                this.setNoteSelected(id, on);
                const box = this.shadowRoot.querySelector('input[data-note-check="' + id + '"]');
                if (box) {
                    box.checked = on;
                }
            } else {
                this.chooseNote(button.dataset.noteId);
            }
        } else if (button.dataset.noteBack) {
            this.noteId = null;
            this.noteDeleteConfirm = false;
            this.pinnedIssue = null;
            this.hideOverlay();
            this.renderNotes();
        } else if (button.dataset.noteElement !== undefined) {
            const note = this.notes.find((item) => item.id === this.noteId);
            if (note) {
                this.openNoteElement(note, Number(button.dataset.noteElement));
            }
        }
    }

    gripDown(event) {
        const raw = event.target instanceof Element ? event.target : event.target.parentElement;
        const grip = raw && raw.closest("[data-grip]");
        if (!grip || event.button !== 0) {
            return;
        }
        const rect = grip.closest(".panel").getBoundingClientRect();
        this.drag = { ox: event.clientX - rect.left, oy: event.clientY - rect.top };
        grip.setPointerCapture(event.pointerId);
        event.preventDefault();
    }

    gripMove(event) {
        if (!this.drag) {
            return;
        }
        const host = this.getBoundingClientRect();
        const panel = this.shadowRoot.querySelector(".panel.open");
        const left = event.clientX - this.drag.ox - host.left;
        if (this.growsUp() && panel) {
            const desiredTop = event.clientY - this.drag.oy;
            const bottom = host.bottom - (desiredTop + panel.offsetHeight);
            this.place(left, null, bottom);
        } else {
            this.place(left, event.clientY - this.drag.oy - host.top, null);
        }
    }

    gripUp() {
        if (!this.drag) {
            return;
        }
        this.drag = null;
        this.panelDragged = true;
        try {
            localStorage.setItem("doska.panel", JSON.stringify(this.panelPos));
        } catch {
            // Ignore storage failures.
        }
    }

    key(event) {
        this.meta = event.metaKey || event.ctrlKey;
        if (inspectChord(event)) {
            event.preventDefault();
            event.stopPropagation();
            this.setTool("inspect");
            return;
        }
        if (this.depthOpen && event.type === "keydown") {
            if (event.key === "Escape") {
                event.preventDefault();
                this.closeDepth();
                return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const count = this.depthItems.length;
                if (count === 0) {
                    return;
                }
                const delta = event.key === "ArrowDown" ? 1 : -1;
                this.focusDepth((this.depthIndex + delta + count) % count);
                return;
            }
            if (event.key === "Enter") {
                event.preventDefault();
                this.chooseDepth(this.depthIndex);
                return;
            }
        }
        if (event.type === "keydown" && event.key === "Escape" && this.tool) {
            event.preventDefault();
            if (this.tool === "notes" && (this.noteListConfirm || this.noteDeleteConfirm)) {
                this.noteListConfirm = null;
                this.noteDeleteConfirm = false;
                this.renderNotes();
                return;
            }
            if (this.tool === "notes" && this.noteId) {
                this.noteId = null;
                this.noteDeleteConfirm = false;
                this.pinnedIssue = null;
                this.hideOverlay();
                this.renderNotes();
                return;
            }
            if (this.tool === "notes" && this.noteSelect) {
                this.noteSelect = false;
                this.noteSelected = [];
                this.renderNotes();
                return;
            }
            this.setTool(null);
            return;
        }
        if (this.hoverEl && this.hoverEl.isConnected && this.inspecting && !this.depthOpen) {
            this.paintTarget(this.hoverEl, this.meta);
        }
    }

    ignored(target) {
        if (!(target instanceof Element)) {
            return true;
        }
        return isSkipped(target);
    }

    hover(event) {
        if (!this.inspecting || this.depthOpen) {
            return;
        }
        if (this.ignored(event.target)) {
            this.hideOverlay();
            return;
        }
        const el = event.target instanceof Element ? event.target : null;
        if (!el) {
            return;
        }
        this.hoverEl = el;
        this.paintTarget(el, this.meta);
    }

    paintTarget(el, sourceTone) {
        const rect = el.getBoundingClientRect();
        Object.assign(this.highlight.style, {
            display: "block",
            left: rect.left + "px",
            top: rect.top + "px",
            width: rect.width + "px",
            height: rect.height + "px",
            border: "1px dashed " + (sourceTone ? "#7c3aed" : "#2563eb"),
            background: sourceTone ? "rgba(124, 58, 237, 0.12)" : "rgba(37, 99, 235, 0.12)",
        });
        const source = resolveSource(el);
        const label = sourceTone ? (componentLabel(source.stack) || el.tagName.toLowerCase()) : el.tagName.toLowerCase();
        this.badge.textContent = label;
        this.badge.title = source.file ? source.file + ":" + source.line : "";
        this.badge.style.display = "block";
        this.badge.style.background = sourceTone ? "#7c3aed" : "#2563eb";
        const top = Math.max(0, rect.top - 18);
        this.badge.style.left = Math.min(rect.right - 8, window.innerWidth - 40) + "px";
        this.badge.style.top = top + "px";
        this.badge.style.transform = "translateX(-100%)";
    }

    hideOverlay() {
        this.hoverEl = null;
        if (this.highlight) {
            this.highlight.style.display = "none";
        }
        if (this.badge) {
            this.badge.style.display = "none";
        }
    }

    pointerDown(event) {
        if (!this.depthOpen || event.button !== 0) {
            return;
        }
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }
        if (this.depth.contains(target) || this.contains(target)) {
            return;
        }
        this.closeDepth();
        this.suppressClick = true;
    }

    depthMenu(event) {
        if (event.target instanceof Element && isSkipped(event.target)) {
            if (this.depth?.contains(event.target)) {
                event.preventDefault();
            }
            return;
        }
        if (!this.inspecting || this.ignored(event.target)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const elements = depthTargets(event.clientX, event.clientY);
        if (elements.length === 0) {
            this.closeDepth();
            return;
        }
        this.openDepth(elements, event.clientX, event.clientY);
    }

    openDepth(elements, x, y) {
        this.depthOpen = true;
        this.depthItems = elements;
        this.depthIndex = 0;
        this.depth.replaceChildren();
        elements.forEach((el, index) => {
            const row = document.createElement("div");
            row.dataset.depthRow = "1";
            row.setAttribute("role", "menuitem");
            const label = document.createElement("span");
            label.dataset.depthLabel = "1";
            label.textContent = depthLabel(el);
            const size = document.createElement("span");
            size.dataset.depthSize = "1";
            size.textContent = depthSize(el.getBoundingClientRect());
            row.append(label, size);
            const source = resolveSource(el);
            const target = openTarget(source, this.config.engine, this.mode);
            const fileLabel = depthFile(target);
            if (fileLabel) {
                const file = document.createElement("span");
                file.dataset.depthFile = "1";
                file.textContent = fileLabel;
                file.title = target.file;
                row.append(file);
            }
            const url = editorUrl(this.editorConfig(), target.file, target.line);
            if (url) {
                const open = document.createElement("a");
                open.href = url;
                open.dataset.depthOpen = "1";
                open.textContent = "Open";
                open.setAttribute("aria-label", "Open in editor");
                open.addEventListener("click", (click) => {
                    click.stopPropagation();
                });
                row.append(open);
            }
            const template = componentTemplate(source, this.config.engine);
            const templateUrl = template ? editorUrl(this.editorConfig(), template.file, template.line) : null;
            if (templateUrl) {
                const link = document.createElement("a");
                link.href = templateUrl;
                link.dataset.depthTemplate = "1";
                link.textContent = "Template";
                link.title = template.file + ":" + template.line;
                link.setAttribute("aria-label", "Open component template");
                link.addEventListener("click", (click) => {
                    click.stopPropagation();
                });
                row.append(link);
            }
            row.addEventListener("mouseenter", () => this.focusDepth(index));
            row.addEventListener("click", (click) => {
                if (click.target instanceof Element && click.target.closest("[data-depth-open], [data-depth-template]")) {
                    return;
                }
                click.preventDefault();
                click.stopPropagation();
                this.chooseDepth(index);
            });
            this.depth.append(row);
        });
        this.depth.hidden = false;
        this.positionDepth(x, y);
        this.focusDepth(0);
    }

    positionDepth(x, y) {
        this.depth.style.left = "0px";
        this.depth.style.top = "0px";
        const box = this.depth.getBoundingClientRect();
        let left = x + 12;
        let top = y + 12;
        if (left + box.width > window.innerWidth - 8) {
            left = Math.max(8, window.innerWidth - box.width - 8);
        }
        if (top + box.height > window.innerHeight - 8) {
            top = Math.max(8, window.innerHeight - box.height - 8);
        }
        this.depth.style.left = left + "px";
        this.depth.style.top = top + "px";
    }

    focusDepth(index) {
        const el = this.depthItems[index];
        if (!el || !el.isConnected) {
            return;
        }
        this.depthIndex = index;
        const rows = this.depth.querySelectorAll("[data-depth-row]");
        rows.forEach((row, rowIndex) => {
            row.setAttribute("aria-current", rowIndex === index ? "true" : "false");
        });
        const row = rows[index];
        if (row) {
            const top = row.offsetTop;
            const bottom = top + row.offsetHeight;
            if (top < this.depth.scrollTop) {
                this.depth.scrollTop = top;
            } else if (bottom > this.depth.scrollTop + this.depth.clientHeight) {
                this.depth.scrollTop = bottom - this.depth.clientHeight;
            }
        }
        this.hoverEl = el;
        this.paintTarget(el, true);
    }

    chooseDepth(index) {
        const el = this.depthItems[index];
        if (!el) {
            return;
        }
        this.addChip(elementInfo(el, pageSnapshot(this.config, this.mode)));
        this.closeDepth();
    }

    closeDepth() {
        this.depthOpen = false;
        this.depthItems = [];
        this.depthIndex = 0;
        if (this.depth) {
            this.depth.hidden = true;
            this.depth.replaceChildren();
        }
    }

    openEditorFor(el) {
        const source = resolveSource(el);
        const target = openTarget(source, this.config.engine, this.mode);
        return this.openEditorAt(target.file, target.line);
    }

    openComponentTemplate(el) {
        const template = componentTemplate(resolveSource(el), this.config.engine);
        if (!template) {
            return false;
        }
        return this.openEditorAt(template.file, template.line);
    }

    openEditorAt(file, line) {
        const url = editorUrl(this.editorConfig(), file, line);
        if (!url) {
            return false;
        }
        // A rendered link, clicked while the user's gesture is still active.
        // display:none and preventDefault both drop the editor protocol.
        const link = document.createElement("a");
        link.href = url;
        link.dataset.doskaEditor = "1";
        Object.assign(link.style, {
            position: "fixed",
            left: "0",
            top: "0",
            width: "1px",
            height: "1px",
            overflow: "hidden",
            opacity: "0",
        });
        (document.body || document.documentElement).append(link);
        link.click();
        setTimeout(() => link.remove(), 1000);
        return true;
    }

    pick(event) {
        if (this.suppressClick) {
            this.suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (!this.inspecting || this.ignored(event.target)) {
            return;
        }
        if (this.depthOpen && this.depth && event.target instanceof Element && this.depth.contains(event.target)) {
            return;
        }
        const el = event.target instanceof Element ? event.target : event.target.parentElement;
        if (!el) {
            return;
        }
        if (event.altKey && !event.metaKey && !event.ctrlKey && this.openComponentTemplate(el)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if ((event.metaKey || event.ctrlKey) && this.openEditorFor(el)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (navigationLink(el)) {
            this.saveDraft();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.addChip(elementInfo(el, pageSnapshot(this.config, this.mode)));
    }

    addChip(info, restoring = false) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.contentEditable = "false";
        chip.dataset.chip = "1";
        chip._info = info;
        const label = document.createElement("span");
        label.textContent = chipLabel(info);
        const remove = document.createElement("span");
        remove.textContent = "×";
        remove.setAttribute("aria-hidden", "true");
        chip.append(label, remove);
        chip.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            chip.remove();
            this.syncPlaceholder();
            this.noteChanged();
            this.saveDraft();
        });
        this.chips.push(info);
        if (restoring) {
            this.editor.append(chip);
            return;
        }
        const space = document.createTextNode(" ");
        this.editor.append(chip, space);
        this.syncPlaceholder();
        this.noteChanged();
        this.editor.focus({ preventScroll: true });
        this.placeCaretAfter(space);
        this.saveDraft();
    }

    placeCaretAfter(node) {
        const range = document.createRange();
        if (node.nodeType === Node.TEXT_NODE) {
            range.setStart(node, node.length);
        } else {
            range.setStartAfter(node);
        }
        range.collapse(true);
        const root = this.editor.getRootNode();
        const selection = typeof root.getSelection === "function" ? root.getSelection() : window.getSelection();
        if (!selection) {
            return;
        }
        selection.removeAllRanges();
        selection.addRange(range);
        this.keepCaret();
    }

    syncPlaceholder() {
        const empty = this.editor.textContent.trim() === "" && this.editor.querySelector("[data-chip]") === null;
        this.placeholder.style.display = empty ? "block" : "none";
    }

    saveDraft() {
        if (!this.editor) {
            return;
        }
        writeDraft(editorParts(this.editor.childNodes), this.tool === "inspect");
    }

    editorHasDraft() {
        return editorParts(this.editor.childNodes).some((part) => {
            if (part.type === "chip") {
                return true;
            }
            return part.type === "text" && part.text.trim() !== "";
        });
    }

    restoreDraft(keepClosed) {
        if (!this.editor || this.editorHasDraft()) {
            return;
        }
        const draft = readDraft();
        if (!draft) {
            return;
        }
        this.editor.replaceChildren();
        this.chips = [];
        let last = null;
        for (const part of draft.parts) {
            if (!part || typeof part !== "object") {
                continue;
            }
            if (part.type === "text") {
                last = document.createTextNode(part.text || "");
                this.editor.append(last);
            } else if (part.type === "chip" && part.info && typeof part.info === "object") {
                this.addChip(part.info, true);
                last = this.editor.lastChild;
            }
        }
        this.refreshChipLabels();
        this.syncPlaceholder();
        if (!keepClosed && draft.open) {
            this.setTool("inspect");
            if (last) {
                this.placeCaretAfter(last);
            }
            return;
        }
        this.saveDraft();
    }

    refreshChipLabels() {
        if (!this.editor) {
            return;
        }
        for (const chip of this.editor.querySelectorAll("[data-chip]")) {
            const label = chip.querySelector("span");
            if (label && chip._info) {
                label.textContent = chipLabel(chip._info);
            }
        }
    }

    refreshPageConfig() {
        const node = document.getElementById("doska-page");
        if (node) {
            try {
                const page = JSON.parse(node.textContent || "");
                if (page && typeof page === "object") {
                    if (Object.prototype.hasOwnProperty.call(page, "controller")) {
                        this.config.controller = page.controller || null;
                    }
                    if (Object.prototype.hasOwnProperty.call(page, "source")) {
                        this.config.source = page.source || null;
                    }
                    if (Object.prototype.hasOwnProperty.call(page, "route")) {
                        this.config.route = page.route || null;
                    }
                }
            } catch {
                // Ignore a broken page marker.
            }
        }
        this.refreshChipLabels();
    }

    takeJump() {
        let id = null;
        let index = 0;
        try {
            id = sessionStorage.getItem("doska.jump");
            const storedIndex = sessionStorage.getItem("doska.jumpIndex");
            if (id || storedIndex) {
                sessionStorage.removeItem("doska.jump");
                sessionStorage.removeItem("doska.jumpIndex");
            }
            if (storedIndex && /^\d+$/.test(storedIndex)) {
                index = Number(storedIndex);
            }
        } catch {
            id = null;
        }
        return { id, index };
    }

    rememberJump(id, index) {
        try {
            sessionStorage.setItem("doska.jump", id);
            sessionStorage.setItem("doska.jumpIndex", String(index));
        } catch {
            // The next page opens the list without a selected note.
        }
    }

    discard() {
        this.chips = [];
        this.editor.replaceChildren();
        this.syncPlaceholder();
        if (this.copyLabel) {
            this.copyLabel.textContent = "Copy prompt";
        }
        if (this.sendLabel) {
            this.sendLabel.textContent = "Add";
        }
        this.setTool(null);
    }

    noteChanged() {
        if (this.sendLabel && this.sendLabel.textContent === "Added") {
            this.sendLabel.textContent = "Add";
        }
    }

    editorContent() {
        const chips = [];
        let text = "";
        for (const node of this.editor.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                text += node.textContent;
            } else if (node.dataset && node.dataset.chip) {
                text += "[selected_element](reference#" + chips.length + ")";
                chips.push(node._info);
            }
        }
        return { chips, text };
    }

    async writeClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            const area = document.createElement("textarea");
            area.value = text;
            document.body.append(area);
            area.select();
            document.execCommand("copy");
            area.remove();
        }
    }

    async send() {
        if (this.sending) {
            return;
        }
        const content = this.editorContent();
        if (content.text.trim() === "" && content.chips.length === 0) {
            return;
        }
        this.sending = true;
        this.sendLabel.textContent = "Adding";
        try {
            const response = await fetch(this.config.notes || "/_doska/notes", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json",
                },
                body: JSON.stringify(noteBody(this.config, content, this.mode)),
            });
            this.sendLabel.textContent = response.ok ? "Added" : "Add failed";
        } catch {
            this.sendLabel.textContent = "Add failed";
        } finally {
            this.sending = false;
        }
        if (this.sendLabel.textContent === "Add failed") {
            window.setTimeout(() => {
                if (this.sendLabel.textContent === "Add failed") {
                    this.sendLabel.textContent = "Add";
                }
            }, 1600);
        }
    }

    async copy() {
        const content = this.editorContent();
        this.chips = content.chips;
        await this.writeClipboard(buildPrompt(this.config, content.chips, content.text, this.mode));
        this.copyLabel.textContent = "Copied";
        window.setTimeout(() => {
            if (this.copyLabel.textContent === "Copied") {
                this.copyLabel.textContent = "Copy prompt";
            }
        }, 1600);
    }

    runScan() {
        this.issues = scanPage();
        this.pinnedIssue = null;
        const list = this.shadowRoot.querySelector("[data-issues]");
        const count = this.shadowRoot.querySelector("[data-count]");
        list.replaceChildren();
        count.textContent = this.issues.length === 0
            ? "No issues"
            : this.issues.length + (this.issues.length === 1 ? " issue" : " issues");
        if (this.issues.length === 0) {
            const empty = document.createElement("p");
            empty.className = "empty";
            empty.textContent = "No accessibility issues found on this page.";
            list.append(empty);
        } else {
            this.issues.forEach((issue, index) => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "issue";
                button.dataset.issue = String(index);
                const title = document.createElement("strong");
                title.textContent = issue.message;
                const meta = document.createElement("span");
                meta.textContent = issue.where;
                button.append(title, meta);
                list.append(button);
            });
        }
        if (this.findingsLabel) {
            this.findingsLabel.textContent = "Copy findings";
        }
    }

    showIssue(index) {
        const issue = this.issues[index];
        if (!issue || !issue.el.isConnected) {
            return;
        }
        this.pinnedIssue = issue;
        issue.el.scrollIntoView({ block: "center", inline: "nearest" });
        this.shadowRoot.querySelectorAll(".issue").forEach((button, buttonIndex) => {
            button.classList.toggle("active", buttonIndex === index);
        });
        this.paintPin();
    }

    reflowPin() {
        if (this.inspecting || !this.pinnedIssue) {
            return;
        }
        this.paintPin();
    }

    paintPin() {
        const el = this.pinnedIssue && this.pinnedIssue.el;
        if (!el || !el.isConnected) {
            this.hideOverlay();
            return;
        }
        const rect = el.getBoundingClientRect();
        Object.assign(this.highlight.style, {
            display: "block",
            left: rect.left + "px",
            top: rect.top + "px",
            width: Math.max(rect.width, 2) + "px",
            height: Math.max(rect.height, 2) + "px",
            border: "2px solid #f59e0b",
            background: "rgba(245, 158, 11, 0.18)",
        });
        if (this.badge) {
            this.badge.style.display = "none";
        }
    }

    async copyFindings() {
        const lines = ["Accessibility findings for " + location.href, ""];
        if (this.issues.length === 0) {
            lines.push("No issues found.");
        }
        this.issues.forEach((issue, index) => {
            lines.push((index + 1) + ". " + issue.message);
            lines.push("   " + issue.where);
            if (issue.selector && issue.selector !== issue.where) {
                lines.push("   " + issue.selector);
            }
        });
        await this.writeClipboard(lines.join("\n"));
        this.findingsLabel.textContent = "Copied";
        window.setTimeout(() => {
            if (this.findingsLabel.textContent === "Copied") {
                this.findingsLabel.textContent = "Copy findings";
            }
        }, 1600);
    }

    startNotesPoll() {
        this.stopNotesPoll();
        if (this.notesJson !== "") {
            this.renderNotes();
        }
        this.loadNotes();
        this.notesTimer = window.setInterval(() => this.loadNotes(), 2000);
    }

    stopNotesPoll() {
        if (this.notesTimer) {
            window.clearInterval(this.notesTimer);
            this.notesTimer = null;
        }
        this.notesRequest += 1;
    }

    async loadNotes() {
        const token = ++this.notesRequest;
        const url = (this.config && this.config.notes) || "/_doska/notes";
        try {
            const response = await fetch(url, { headers: { Accept: "application/json" } });
            if (token !== this.notesRequest) {
                return;
            }
            if (!response.ok) {
                this.notesError = true;
                this.notes = [];
            } else {
                const body = await response.json();
                this.notes = Array.isArray(body.notes) ? body.notes : [];
                this.notesError = false;
            }
        } catch {
            if (token !== this.notesRequest) {
                return;
            }
            this.notesError = true;
            this.notes = [];
        }
        const next = (this.notesError ? "error:" : "ok:") + JSON.stringify(this.notes);
        const jump = this.pendingJump && this.notes.find((item) => item.id === this.pendingJump);
        if (jump) {
            const index = this.pendingJumpIndex || 0;
            this.pendingJump = null;
            this.pendingJumpIndex = 0;
            this.noteId = jump.id;
            this.notesJson = next;
            this.renderNotes();
            this.jumpToElement(jump, index);
            return;
        }
        if (next === this.notesJson) {
            return;
        }
        this.notesJson = next;
        this.renderNotes();
    }

    renderNotes() {
        const filters = this.shadowRoot.querySelector("[data-note-filters]");
        const list = this.shadowRoot.querySelector("[data-notes]");
        if (!filters || !list) {
            return;
        }
        const ids = new Set(this.notes.map((note) => note.id));
        this.noteSelected = this.noteSelected.filter((id) => ids.has(id));
        if (this.notes.length === 0) {
            this.noteSelect = false;
            this.noteListConfirm = null;
        }
        const scroll = list.scrollTop;
        if (this.noteId) {
            this.renderNoteDetail(filters, list);
            this.paintNoteActions();
            this.reanchorNotes();
            return;
        }
        this.noteDeleteConfirm = false;
        filters.replaceChildren();
        for (const status of NOTE_STATUSES) {
            const count = this.notes.filter((note) => note.status === status).length;
            if (count === 0 && !this.noteFilter.includes(status)) {
                continue;
            }
            const button = document.createElement("button");
            button.type = "button";
            button.className = "note-filter";
            button.dataset.noteFilter = status;
            button.setAttribute("aria-pressed", this.noteFilter.includes(status) ? "true" : "false");
            button.setAttribute("aria-label", NOTE_LABELS[status] + " " + count);
            const dot = document.createElement("span");
            dot.className = "note-dot";
            dot.dataset.status = status;
            const total = document.createElement("span");
            total.textContent = String(count);
            button.append(dot, total);
            filters.append(button);
        }
        const active = this.noteFilter;
        const visible = [...this.notes].reverse().filter((note) => active.length === 0 || active.includes(note.status));
        list.replaceChildren();
        if (this.notesError) {
            list.append(this.noteEmpty("Could not load notes."));
        } else if (this.notes.length === 0) {
            list.append(this.noteEmpty("No notes yet."));
        } else if (visible.length === 0) {
            list.append(this.noteEmpty("No matching notes."));
        } else {
            for (const note of visible) {
                list.append(this.noteCard(note));
            }
        }
        list.scrollTop = scroll;
        this.paintNoteActions();
        this.reanchorNotes();
    }

    noteEmpty(message) {
        const empty = document.createElement("p");
        empty.className = "empty";
        empty.textContent = message;
        return empty;
    }

    noteCard(note) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "note-card";
        button.dataset.noteId = note.id;
        button.dataset.status = note.status || "pending";
        const top = document.createElement("span");
        top.className = "note-top";
        const dot = document.createElement("span");
        dot.className = "note-dot";
        dot.dataset.status = note.status || "pending";
        const label = document.createElement("span");
        label.className = "note-label";
        label.dataset.status = note.status || "pending";
        label.textContent = NOTE_LABELS[note.status] || "Pending";
        const time = document.createElement("span");
        time.className = "note-time";
        time.textContent = timeAgo(note.createdAt);
        top.append(dot, label, time);
        const comment = document.createElement("span");
        comment.textContent = notePreview(note.text) || "No comment";
        button.append(top, comment);
        const replies = Array.isArray(note.replies) ? note.replies.length : 0;
        const path = notePath(note.url);
        if (path || replies > 0) {
            const foot = document.createElement("span");
            foot.className = "note-foot";
            const replyText = replies === 1 ? "1 reply" : replies + " replies";
            foot.textContent = replies > 0 ? (path ? path + " · " + replyText : replyText) : path;
            button.append(foot);
        }
        if (!this.noteSelect) {
            return button;
        }
        const row = document.createElement("div");
        row.className = "note-row";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.className = "note-check";
        check.dataset.noteCheck = note.id;
        check.checked = this.noteSelected.includes(note.id);
        check.setAttribute("aria-label", "Select note");
        row.append(check, button);
        return row;
    }

    renderNoteDetail(filters, list) {
        const note = this.notes.find((item) => item.id === this.noteId);
        if (!note) {
            this.noteId = null;
            this.noteDeleteConfirm = false;
            this.renderNotes();
            return;
        }
        filters.replaceChildren();
        const back = document.createElement("button");
        back.type = "button";
        back.className = "note-back";
        back.dataset.noteBack = "1";
        back.textContent = "All notes";
        filters.append(back);
        list.replaceChildren();
        const top = document.createElement("div");
        top.className = "note-top";
        const dot = document.createElement("span");
        dot.className = "note-dot";
        dot.dataset.status = note.status || "pending";
        const label = document.createElement("span");
        label.className = "note-label";
        label.dataset.status = note.status || "pending";
        label.textContent = NOTE_LABELS[note.status] || "Pending";
        const time = document.createElement("span");
        time.className = "note-time";
        time.textContent = timeAgo(note.createdAt);
        top.append(dot, label, time);
        const comment = document.createElement("p");
        comment.className = "note-comment";
        comment.textContent = notePreview(note.text) || "No comment";
        list.append(top, comment);
        (note.elements || []).forEach((element, index) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "note-loc";
            button.dataset.noteElement = String(index);
            button.dataset.status = note.status || "pending";
            const tag = element.tag || element.tagName || "";
            const where = element.location || [tag, element.selector || ""].filter(Boolean).join(" ");
            const path = element.url && !samePage(element.url) ? notePath(element.url) : "";
            button.textContent = path ? (where || "element") + " · " + path : (where || "element");
            list.append(button);
        });
        for (const reply of note.replies || []) {
            const block = document.createElement("div");
            block.className = "note-reply";
            block.textContent = reply.text || "";
            const when = document.createElement("span");
            when.textContent = timeAgo(reply.at);
            block.append(when);
            list.append(block);
        }
    }

    reanchorNotes() {
        if (this.tool !== "notes" || this.panelDragged || !this.shadowRoot) {
            return;
        }
        const panel = this.shadowRoot.querySelector('.panel[data-panel="notes"]');
        if (panel && panel.classList.contains("open")) {
            this.anchor();
        }
    }

    toggleNoteFilter(status) {
        if (!NOTE_STATUSES.includes(status)) {
            return;
        }
        const index = this.noteFilter.indexOf(status);
        if (index === -1) {
            this.noteFilter.push(status);
        } else {
            this.noteFilter.splice(index, 1);
        }
        this.renderNotes();
    }

    chooseNote(id) {
        const note = this.notes.find((item) => item.id === id);
        if (!note) {
            return;
        }
        if (note.url && !samePage(note.url)) {
            this.rememberJump(note.id, 0);
            location.href = note.url;
            return;
        }
        this.noteId = note.id;
        this.noteDeleteConfirm = false;
        this.renderNotes();
        this.jumpToElement(note, 0);
    }

    paintNoteActions() {
        const actions = this.shadowRoot.querySelector("[data-note-actions]");
        if (!actions) {
            return;
        }
        actions.replaceChildren();
        if (!this.noteId) {
            this.paintListActions(actions);
            return;
        }
        if (this.noteDeleteConfirm) {
            const ask = document.createElement("span");
            ask.className = "note-confirm";
            ask.textContent = "Delete this note?";
            const yes = document.createElement("button");
            yes.type = "button";
            yes.className = "note-delete";
            yes.setAttribute("data-note-delete-confirm", "");
            yes.textContent = this.noteDeleting ? "Deleting" : "Delete";
            yes.disabled = this.noteDeleting;
            const no = document.createElement("button");
            no.type = "button";
            no.className = "note-cancel";
            no.setAttribute("data-note-delete-cancel", "");
            no.textContent = "Cancel";
            actions.append(ask, yes, no);
            return;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = "note-delete";
        button.setAttribute("data-note-delete", "");
        button.textContent = "Delete";
        actions.append(button);
    }

    paintListActions(actions) {
        if (this.notesError || this.notes.length === 0) {
            return;
        }
        if (this.noteListConfirm === "all") {
            const count = this.notes.length;
            this.confirmActions(actions, count === 1 ? "Delete this note?" : "Delete all " + count + " notes?");
            return;
        }
        if (this.noteListConfirm === "selected") {
            const count = this.noteSelected.length;
            if (count === 0) {
                this.noteListConfirm = null;
            } else {
                this.confirmActions(actions, "Delete " + count + (count === 1 ? " note?" : " notes?"));
                return;
            }
        }
        const select = document.createElement("button");
        select.type = "button";
        select.className = "note-cancel";
        select.setAttribute("data-note-select", "");
        select.setAttribute("aria-pressed", this.noteSelect ? "true" : "false");
        select.textContent = "Select";
        actions.append(select);
        if (this.noteSelect) {
            const visible = this.visibleNotes().map((note) => note.id);
            const allOn = visible.length > 0 && visible.every((id) => this.noteSelected.includes(id));
            const all = document.createElement("button");
            all.type = "button";
            all.className = "note-cancel";
            all.setAttribute("data-note-select-all", "");
            all.setAttribute("aria-pressed", allOn ? "true" : "false");
            all.textContent = "All";
            all.setAttribute("aria-label", "Select all visible notes");
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "note-delete";
            remove.setAttribute("data-note-delete-selected", "");
            remove.textContent = "Delete";
            remove.disabled = this.noteSelected.length === 0;
            actions.append(all, remove);
            return;
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "note-delete";
        remove.setAttribute("data-note-delete-all", "");
        remove.textContent = "Delete all";
        actions.append(remove);
    }

    confirmActions(actions, text) {
        const ask = document.createElement("span");
        ask.className = "note-confirm";
        ask.textContent = text;
        const yes = document.createElement("button");
        yes.type = "button";
        yes.className = "note-delete";
        yes.setAttribute("data-note-list-confirm", "");
        yes.textContent = this.noteDeleting ? "Deleting" : "Delete";
        yes.disabled = this.noteDeleting;
        const no = document.createElement("button");
        no.type = "button";
        no.className = "note-cancel";
        no.setAttribute("data-note-list-cancel", "");
        no.textContent = "Cancel";
        no.disabled = this.noteDeleting;
        actions.append(ask, yes, no);
    }

    visibleNotes() {
        const active = this.noteFilter;
        return [...this.notes].reverse().filter((note) => active.length === 0 || active.includes(note.status));
    }

    setNoteSelected(id, on) {
        if (!id) {
            return;
        }
        const has = this.noteSelected.includes(id);
        if (on && !has) {
            this.noteSelected.push(id);
        } else if (!on && has) {
            this.noteSelected = this.noteSelected.filter((item) => item !== id);
        }
        this.noteListConfirm = null;
        this.paintNoteActions();
    }

    toggleSelectVisible() {
        const visible = this.visibleNotes().map((note) => note.id);
        const allOn = visible.length > 0 && visible.every((id) => this.noteSelected.includes(id));
        if (allOn) {
            this.noteSelected = this.noteSelected.filter((id) => !visible.includes(id));
        } else {
            for (const id of visible) {
                if (!this.noteSelected.includes(id)) {
                    this.noteSelected.push(id);
                }
            }
        }
        this.noteListConfirm = null;
        this.renderNotes();
    }

    confirmListDelete() {
        if (this.noteListConfirm === "all") {
            this.deleteNotes(this.notes.map((note) => note.id));
            return;
        }
        if (this.noteListConfirm === "selected") {
            this.deleteNotes(this.noteSelected.slice());
        }
    }

    async deleteNote() {
        if (!this.noteId) {
            return;
        }
        await this.deleteNotes([this.noteId]);
    }

    async deleteNotes(ids) {
        const pending = [...new Set(ids)].filter((id) => this.notes.some((note) => note.id === id));
        if (pending.length === 0 || this.noteDeleting) {
            return;
        }
        this.noteDeleting = true;
        this.notesRequest += 1;
        this.paintNoteActions();
        const base = (this.config && this.config.notes) || "/_doska/notes";
        const removed = [];
        let failed = false;
        for (const id of pending) {
            try {
                const response = await fetch(base + "/" + id, { method: "DELETE", headers: { Accept: "application/json" } });
                if (!response.ok) {
                    failed = true;
                    break;
                }
                removed.push(id);
            } catch {
                failed = true;
                break;
            }
        }
        this.notesRequest += 1;
        this.noteDeleting = false;
        if (removed.length > 0) {
            this.notes = this.notes.filter((note) => !removed.includes(note.id));
            this.noteSelected = this.noteSelected.filter((id) => !removed.includes(id));
            this.notesJson = (this.notesError ? "error:" : "ok:") + JSON.stringify(this.notes);
        }
        if (this.noteId && removed.includes(this.noteId)) {
            this.noteId = null;
            this.pinnedIssue = null;
            this.hideOverlay();
        }
        this.noteDeleteConfirm = false;
        this.noteListConfirm = null;
        this.renderNotes();
        if (failed) {
            const actions = this.shadowRoot.querySelector("[data-note-actions]");
            if (actions) {
                const message = document.createElement("span");
                message.className = "note-confirm";
                message.textContent = "Could not delete.";
                actions.replaceChildren(message);
            }
        }
    }

    openNoteElement(note, index) {
        const element = (note.elements || [])[index];
        if (!element) {
            return;
        }
        if (element.url && !samePage(element.url)) {
            this.rememberJump(note.id, index);
            location.href = element.url;
            return;
        }
        this.noteId = note.id;
        this.jumpToElement(note, index);
    }

    jumpToElement(note, index) {
        const element = (note.elements || [])[index];
        if (!element) {
            return;
        }
        let el = null;
        if (element.selector) {
            try {
                el = document.querySelector(element.selector);
            } catch {
                el = null;
            }
        }
        if (!el && element.location && window.CSS && typeof CSS.escape === "function") {
            try {
                el = document.querySelector('[data-doska-loc="' + CSS.escape(element.location) + '"]');
            } catch {
                el = null;
            }
        }
        if (!el || !el.isConnected) {
            return;
        }
        this.pinnedIssue = { el };
        el.scrollIntoView({ block: "center", inline: "nearest" });
        this.paintPin();
    }
}

if (!customElements.get("doska-toolbar")) {
    customElements.define("doska-toolbar", DoskaToolbar);
}
