import {headingPane, renderWeight, RenderWeight} from "./weight-controls";
import {BoldStrokeCache} from "./bold-stroke";
import {EMOJI_UNICODE_RANGE, emojiRuntimeFamily, fallbackAlias, familyForChoices, quoteFamily, runtimeFamily, variableWeightForChoices} from "./font-utils";
import {BaseFontTarget, FontChoice, FontTarget, HEADING_TARGETS, HeadingTarget, ImportedFont, isHeading, PluginState, SystemFont, TargetSettings} from "./types";
import {mermaidOverrides, MERMAID_TEXT} from "./mermaid";
import {mindmapOverrides} from "./mindmap";
import {supportsGraphFonts, supportsMindmapFonts} from "./compatibility";

// SiYuan's PDF/HTML export copies every `style[id^="snippetCSS"]` from the
// main window, so this id carries the plugin's rules into exports. The snippet
// manager only removes the style elements it created itself.
export const STYLE_ID = "snippetCSS-siyuan-font-studio";
const LEGACY_STYLE_ID = "siyuan-font-studio-overrides";
const SIYUAN_UI_FALLBACK = '"Emojis Additional", "Emojis Reset", BlinkMacSystemFont, Helvetica, "Luxi Sans", "DejaVu Sans", arial, sans-serif, emojis';
const SIYUAN_MONO_FALLBACK = '"Emojis Additional", "Emojis Reset", "JetBrainsMono-Regular", mononoki, Consolas, "Liberation Mono", var(--b3-font-family), monospace';
const SIYUAN_EMOJI_FALLBACK = '"Emojis Additional", emojis';
// SiYuan 3.8.4+ puts its emoji corrections ahead of text fonts; older themes lack the variable.
const EMOJI_RESET = 'var(--b3-font-family-emoji-reset, "Emojis Additional", "Emojis Reset")';
const EDITOR_FAMILY = "var(--b3-font-family-editor, var(--b3-font-family-protyle))";
// Higher than SiYuan's `:root:root` global font rule and theme `:root` rules.
const ROOT_SELECTOR = ":root:root:root";
// SiYuan's fixed editor line height (_typography.scss), also used by code blocks.
const SIYUAN_LINE_HEIGHT = 1.625;
const INLINE_CODE_SELECTORS = '.b3-typography code:not(.hljs), .protyle-wysiwyg span[data-type~="code"]';
const BOLD_MARK = ':where(strong, b, [data-type~="strong"])';
// Both plain and rich document names live here. History panels reuse the input class alone.
const DOCUMENT_TITLE = ".protyle-title .protyle-title__input";
// A SiYuan span can carry both code and strong. Exclude it from weight rules only.
const INLINE_CODE_WEIGHT_SELECTORS = `:is(${INLINE_CODE_SELECTORS}):not(${BOLD_MARK}, ${BOLD_MARK} *)`;
const MONO_BLOCK_SELECTORS = '.b3-typography .hljs, .protyle-wysiwyg .hljs, .protyle-linenumber__rows, textarea[style*="--b3-font-family-code"], textarea[style*="--b3-font-family-editor-code"]';
const CODE_BLOCK_SELECTORS = ".b3-typography .code-block, .protyle-wysiwyg .code-block";

export interface ApplyOptions {
    /** Fallback for SiYuan builds without the editor font-size plugin API. */
    cssEditorFontSize?: boolean;
    headingSize?: (target: HeadingTarget) => number;
    systemFonts?: SystemFont[];
    fontUrls?: ReadonlyMap<string, string>;
}

export class StyleManager {
    private baselineFamilies: Record<BaseFontTarget, string>;

    constructor(private readonly boldStrokes = new BoldStrokeCache()) {
        document.getElementById(LEGACY_STYLE_ID)?.remove();
        this.baselineFamilies = this.readBaselineFamilies();
    }

    private readBaselineFamilies(): Record<BaseFontTarget, string> {
        const computed = getComputedStyle(document.documentElement);
        const baselineUi = computed.getPropertyValue("--b3-font-family").trim() || SIYUAN_UI_FALLBACK;
        const resolveReferences = (value: string, fallback: string, references: Record<string, string> = {}) => {
            let resolved = value.trim() || fallback;
            for (const [name, replacement] of Object.entries({"--b3-font-family": baselineUi, ...references})) {
                resolved = resolved.split(`var(${name})`).join(replacement);
            }
            return resolved;
        };
        const baselineProtyle = resolveReferences(computed.getPropertyValue("--b3-font-family-protyle"), baselineUi);
        const baselineCode = resolveReferences(computed.getPropertyValue("--b3-font-family-code"), SIYUAN_MONO_FALLBACK);
        const baselineEditor = resolveReferences(computed.getPropertyValue("--b3-font-family-editor"), baselineProtyle, {"--b3-font-family-protyle": baselineProtyle});
        return {
            ui: baselineUi,
            content: baselineEditor,
            mono: resolveReferences(computed.getPropertyValue("--b3-font-family-editor-code"), baselineCode, {"--b3-font-family-code": baselineCode}),
            graph: computed.getPropertyValue("--b3-font-family-graph").trim() || "arial",
            emoji: computed.getPropertyValue("--b3-font-family-emoji").trim() || SIYUAN_EMOJI_FALLBACK,
            math: computed.getPropertyValue("--b3-font-family-math").trim() || "KaTeX_Math",
            mermaid: "sans-serif",
            mindmap: baselineEditor,
        };
    }

    /** Returns whether SiYuan's or the theme's font stacks changed. */
    refreshBaselines(): boolean {
        const style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
        const previous = JSON.stringify(this.baselineFamilies);
        // Read SiYuan's and the theme's values without the plugin's overrides.
        if (style) style.disabled = true;
        try {
            this.baselineFamilies = this.readBaselineFamilies();
        } finally {
            if (style) style.disabled = false;
        }
        return JSON.stringify(this.baselineFamilies) !== previous;
    }

    getBaselineFamily(target: FontTarget): string {
        return this.baselineFamilies[isHeading(target) ? "content" : target];
    }

    apply(state: PluginState, loadedIds: Set<string>, emojiLoadedIds = loadedIds, options: ApplyOptions = {}): void {
        const vars: Array<[string, string]> = [];
        const effectiveChoices = (choices: FontChoice[]) => isOnlySiyuanDefault(choices) ? [] : choices;
        const ui = familyForChoices(effectiveChoices(state.targets.ui.fonts), state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.ui);
        const content = familyForChoices(effectiveChoices(state.targets.content.fonts), state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.content);
        const mono = familyForChoices(effectiveChoices(state.targets.mono.fonts), state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.mono);
        const graph = familyForChoices(effectiveChoices(state.targets.graph.fonts), state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.graph);
        const restrictedEmoji = restrictedEmojiFamilies(effectiveChoices(state.targets.emoji.fonts), state.fonts, emojiLoadedIds, this.baselineFamilies.emoji);
        const emoji = restrictedEmoji.family;
        const mathChoices = effectiveMathChoices(state.targets.math.fonts);
        const math = familyForChoices(mathChoices, state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.math);
        const defaultWeight = (pane?: {fonts: FontChoice[]; defaultFontWeight?: number}) =>
            !pane?.fonts[0] || pane.fonts[0].kind === "default" ? pane?.defaultFontWeight : undefined;
        const render = (pane: TargetSettings, size: number) =>
            renderWeight(pane, state.fonts, options.systemFonts ?? [], loadedIds, this.boldStrokes, size);
        const editorSize = state.targets.content.size ?? globalThis.window?.siyuan?.config?.editor?.fontSize ?? 16;
        const monoSize = editorSize * 0.85;
        const mathSize = editorSize * 1.21;
        const mathPane = (pane: TargetSettings, choices: FontChoice[]) =>
            defaultWeight(pane) !== undefined ? pane : {...pane, fonts: choices};
        const primary = {
            ui: render(state.targets.ui, 16),
            content: render(state.targets.content, editorSize),
            mono: render(state.targets.mono, monoSize),
            math: render(mathPane(state.targets.math, mathChoices), mathSize),
        };
        const monoBlockRender = state.targets.mono.decoupled
            ? (state.targets.mono.secondary ? render(state.targets.mono.secondary, monoSize) : {weight: null}) : primary.mono;
        const mathBlockChoices = effectiveMathChoices(state.targets.math.secondary?.fonts || []);
        const mathBlockRender = state.targets.math.decoupled
            ? (state.targets.math.secondary ? render(mathPane(state.targets.math.secondary, mathBlockChoices), mathSize) : {weight: null})
            : primary.math;
        const graphWeight = render(state.targets.graph, 16);
        const mermaid = mermaidOverrides(state, loadedIds, options.systemFonts, this.boldStrokes);
        const weights = {
            ui: primary.ui.weight, content: primary.content.weight, mono: primary.mono.weight, math: primary.math.weight,
            graph: graphWeight.weight, mermaid: mermaid.fontWeight ?? null,
        };
        const mathVariableWeight = defaultWeight(state.targets.math) ?? (mathChoices.length === 1 ? variableWeightForChoices(mathChoices, state.fonts) : null);

        if (ui) vars.push(["--b3-font-family", `${EMOJI_RESET}, ${ui}, ${this.baselineFamilies.ui}`]);
        if (content) {
            const contentStack = `${EMOJI_RESET}, ${content}, ${this.baselineFamilies.content}`;
            vars.push(["--b3-font-family-protyle", contentStack], ["--b3-font-family-editor", contentStack]);
        }
        // Keep documents and code on their original fonts when only the interface changes.
        else if (ui) vars.push(["--b3-font-family-protyle", this.baselineFamilies.content]);
        if (mono) {
            const monoStack = `${EMOJI_RESET}, ${mono}, ${this.baselineFamilies.mono}`;
            vars.push(["--b3-font-family-code", monoStack], ["--b3-font-family-editor-code", monoStack]);
        }
        else if (ui) vars.push(["--b3-font-family-code", this.baselineFamilies.mono]);
        if (weights.mono !== null) vars.push(["--b3-font-weight-editor-code", String(weights.mono)]);
        if (supportsGraphFonts()) {
            if (graph) vars.push(["--b3-font-family-graph", `${graph}, ${this.baselineFamilies.graph}`]);
            if (graphWeight.strokeEm) vars.push(["--bfm-graph-stroke-em", String(graphWeight.strokeEm)]);
            if (weights.graph !== null) vars.push(["--bfm-font-weight-graph", String(weights.graph)]);
        }
        if (emoji) vars.push(["--b3-font-family-emoji", `${emoji}, ${this.baselineFamilies.emoji}`]);
        if (state.targets.ui.size !== null) vars.push(["--b3-font-size", `${state.targets.ui.size}px`]);
        if (options.cssEditorFontSize && state.targets.content.size !== null) vars.push(["--b3-font-size-editor", `${state.targets.content.size}px`]);

        let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
        if (!style) {
            style = document.createElement("style");
            style.id = STYLE_ID;
            document.head.appendChild(style);
        }
        const monoBlock = state.targets.mono.decoupled ? familyForChoices(state.targets.mono.secondary?.fonts || [], state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.mono) || this.baselineFamilies.mono : mono;
        const mathBlock = state.targets.math.decoupled
            ? familyForChoices(mathBlockChoices, state.fonts, loadedIds, runtimeFamily, this.baselineFamilies.math)
            : null;
        const mathBlockVariableWeight = state.targets.math.decoupled
            ? defaultWeight(state.targets.math.secondary) ?? (mathBlockChoices.length === 1 ? variableWeightForChoices(mathBlockChoices, state.fonts) : null)
            : mathVariableWeight;
        const mindmap = mindmapOverrides(state, loadedIds, options.systemFonts, this.boldStrokes);
        const mindmapDeclarations = [
            mindmap.fontFamily ? `font-family: ${mindmap.fontFamily} !important;` : "",
            mindmap.fontSize !== undefined ? `font-size: ${mindmap.fontSize}px !important;` : "",
        ].filter(Boolean).join(" ");
        const mindmapRules = supportsMindmapFonts() ? [
            mindmapDeclarations ? `.mindmap-view .mindmap-view__node, .mindmap-view .mindmap-view__content, .mindmap-view .mindmap-view__editor .protyle-wysiwyg { ${mindmapDeclarations} }` : "",
            // Virtual root and summary nodes keep SiYuan's emphasis weight.
            mindmap.fontWeight !== undefined ? `.mindmap-view .mindmap-view__node:not(.mindmap-view__node--virtual), .mindmap-view .mindmap-view__node:not(.mindmap-view__node--virtual) .mindmap-view__content, .mindmap-view .mindmap-view__editor .protyle-wysiwyg { font-weight: ${mindmap.fontWeight} !important; -webkit-text-stroke-width: ${mindmap.strokeEm ?? 0}em; }` : "",
        ] : [];
        const rootRule = vars.length ? `${ROOT_SELECTOR} { ${vars.map(([name, value]) => `${name}: ${value} !important;`).join(" ")} }` : "";
        let headingStroke = false;
        const headingRules = HEADING_TARGETS.map(target => {
            const settings = state.targets[target];
            const followsEditor = !settings.fonts[0] || settings.fonts[0].kind === "default";
            const inheritWeight = settings.useThemeWeight || (followsEditor && settings.defaultFontWeight === undefined);
            const pane = inheritWeight ? settings : headingPane(settings, state.targets.content, state.fonts, options.systemFonts);
            const first = pane.fonts[0];
            const editor = state.targets.content.fonts[0];
            // A different static face must be loaded by its own runtime family.
            // For the same face leave the entire inherited editor stack intact.
            const variant = followsEditor && first?.kind === "imported" && editor?.kind === "imported" && first.id !== editor.id;
            const choices = variant ? [first, ...settings.fonts.slice(1)] : effectiveChoices(settings.fonts);
            const family = familyForChoices(choices, state.fonts, loadedIds, runtimeFamily, EDITOR_FAMILY);
            const {weight, strokeEm} = inheritWeight ? {weight: null, strokeEm: undefined}
                : render(pane, settings.size ?? options.headingSize?.(target) ?? 16);
            const isTitle = target === "documentTitle";
            if (strokeEm && !isTitle) headingStroke = true;
            const declarations = [
                family ? `font-family: ${emoji ? `${emoji}, ` : ""}${family}, ${EDITOR_FAMILY} !important;` : "",
                settings.size !== null ? `font-size: ${settings.size}px !important;` : "",
                weight !== null ? `font-weight: ${weight} !important;` : "",
                strokeEm ? `-webkit-text-stroke-width: ${strokeEm}em;`
                    : isTitle && weight !== null && primary.content.strokeEm ? "-webkit-text-stroke-width: 0;" : "",
            ].filter(Boolean).join(" ");
            if (!declarations) return "";
            const selector = isTitle ? DOCUMENT_TITLE
                : `.protyle-wysiwyg [data-type="NodeHeading"][data-subtype="${target}"], .b3-typography:not(.b3-typography--default) ${target}`;
            return `${selector} { ${declarations} }`;
        });
        const css = [
            rootRule,
            ...restrictedEmoji.faceRules,
            ...fallbackFaceRules(state, options),
            ...mindmapRules,
            // Diagrams can be rendered before the Mermaid runtime hook is ready.
            mermaid.fontFamily ? `[data-subtype="mermaid"] svg ${MERMAID_TEXT} { font-family: ${mermaid.fontFamily} !important; }` : "",
            mermaid.fontWeight !== undefined ? `[data-subtype="mermaid"] svg ${MERMAID_TEXT} { font-weight: ${mermaid.fontWeight} !important; }` : "",
            this.buildRules(state, {ui, content, mono, graph, emoji, math, mermaid: null, mindmap: null}, {monoBlock, mathBlock}, weights, monoBlockRender.weight, mathBlockRender.weight, mathVariableWeight, mathBlockVariableWeight, options),
            ...syntheticWeightRules(state, primary, monoBlockRender, mathBlockRender, headingStroke, !!mindmap.strokeEm, mermaid.strokeEm),
            ...headingRules,
        ].filter(Boolean).join("\n");
        if (style.textContent !== css) style.textContent = css;
    }

    destroy(): void {
        document.getElementById(STYLE_ID)?.remove();
    }

    private buildRules(state: PluginState, families: Record<BaseFontTarget, string | null>, separated: {monoBlock: string | null; mathBlock: string | null}, weights: {ui: number | null; content: number | null; mono: number | null; graph: number | null; math: number | null; mermaid: number | null}, monoBlockWeight: number | null, mathBlockWeight: number | null, mathVariableWeight: number | null, mathBlockVariableWeight: number | null, options: ApplyOptions): string {
        const rules: string[] = [];
        // Matches SiYuan's global font weight rule; form controls do not inherit it.
        if (weights.ui !== null) rules.push(`body, button, input, select, textarea { font-weight: ${weights.ui}; }`);
        if (weights.content !== null) rules.push(`.b3-typography:not(.b3-typography--default), .protyle-wysiwyg, .protyle-title { font-weight: ${weights.content}; }`);
        if (weights.mono !== null) rules.push(`${INLINE_CODE_WEIGHT_SELECTORS} { font-weight: ${weights.mono} !important; }`);
        if (families.emoji) {
            rules.push(`.b3-typography:not(.b3-typography--default),
.protyle-wysiwyg,
.protyle-title { font-family: ${families.emoji}, ${EDITOR_FAMILY} !important; }`);
        }
        if (state.targets.mono.decoupled && separated.monoBlock) {
            rules.push(`${MONO_BLOCK_SELECTORS} { font-family: ${EMOJI_RESET}, ${separated.monoBlock}, ${this.baselineFamilies.mono} !important;${monoBlockWeight === null ? "" : ` font-weight: ${monoBlockWeight} !important;`} }`);
        } else if (monoBlockWeight !== null) {
            rules.push(`${MONO_BLOCK_SELECTORS} { font-weight: ${monoBlockWeight} !important; }`);
        }
        if (!families.math && weights.math !== null) {
            const root = state.targets.math.decoupled ? ".katex:not(.katex-display .katex)" : ".katex";
            rules.push(`${safeMathSelectors(root)} { font-weight: ${weights.math} !important; }`);
        }
        if (state.targets.math.decoupled && !separated.mathBlock && mathBlockWeight !== null) {
            rules.push(`${safeMathSelectors(".katex-display .katex")} { font-weight: ${mathBlockWeight} !important; }`);
        }
        if (families.math) {
            const fallbackOnly = hasLeadingSiyuanDefault(state.targets.math.fonts);
            const mathFamily = fallbackOnly ? `${families.math}, ${EDITOR_FAMILY}` : `${families.math}, ${this.baselineFamilies.math}`;
            const mathRoot = state.targets.math.decoupled ? ".katex:not(.katex-display .katex)" : ".katex";
            const selectors = fallbackOnly ? fallbackMathSelectors(mathRoot) : safeMathSelectors(mathRoot);
            rules.push(`${selectors} { font-family: ${mathFamily} !important;${weights.math === null ? "" : ` font-weight: ${weights.math} !important;`}${mathVariableWeight === null ? "" : ` font-variation-settings: "wght" ${mathVariableWeight} !important;`} }`);
        }
        if (separated.mathBlock) {
            const fallbackOnly = hasLeadingSiyuanDefault(state.targets.math.secondary?.fonts || []);
            const mathBlockFamily = fallbackOnly ? `${separated.mathBlock}, ${EDITOR_FAMILY}` : `${separated.mathBlock}, ${this.baselineFamilies.math}`;
            const selectors = fallbackOnly ? fallbackMathSelectors(".katex-display .katex") : safeMathSelectors(".katex-display .katex");
            rules.push(`${selectors} { font-family: ${mathBlockFamily} !important;${mathBlockWeight === null ? "" : ` font-weight: ${mathBlockWeight} !important;`}${mathBlockVariableWeight === null ? "" : ` font-variation-settings: "wght" ${mathBlockVariableWeight} !important;`} }`);
        }
        if (weights.mermaid !== null) rules.push(`[data-subtype="mermaid"] svg { font-weight: ${weights.mermaid} !important; }`);
        if (state.targets.ui.size !== null) {
            rules.push(`body > .fn__flex-1, .b3-menu, .b3-dialog, .b3-text-field, .b3-select, .b3-button, .layout-tab-bar { font-size: ${state.targets.ui.size}px !important; }`);
        }
        if (state.targets.mono.size !== null) {
            rules.push(`${INLINE_CODE_SELECTORS} { font-size: ${state.targets.mono.size}px !important; }`);
        }
        const monoBlockSize = state.targets.mono.decoupled ? state.targets.mono.secondary?.size : state.targets.mono.size;
        if (monoBlockSize !== null && monoBlockSize !== undefined) {
            rules.push(`${MONO_BLOCK_SELECTORS} { font-size: ${monoBlockSize}px !important; }`);
        }
        if (state.targets.math.size !== null) {
            const mathRoot = state.targets.math.decoupled ? ".katex:not(.katex-display .katex)" : ".katex";
            rules.push(`.b3-typography ${mathRoot}, .protyle-wysiwyg ${mathRoot} { font-size: ${state.targets.math.size}px !important; }`);
        }
        const mathBlockSize = state.targets.math.decoupled ? state.targets.math.secondary?.size : null;
        if (mathBlockSize !== null && mathBlockSize !== undefined) rules.push(`.b3-typography .katex-display .katex, .protyle-wysiwyg .katex-display .katex { font-size: ${mathBlockSize}px !important; }`);
        // SiYuan writes code-block line heights in px from its own editor font size,
        // so any plugin-controlled code size needs a relative line height.
        if (monoBlockSize != null || (options.cssEditorFontSize && state.targets.content.size !== null)) {
            rules.push(`${CODE_BLOCK_SELECTORS} { line-height: ${SIYUAN_LINE_HEIGHT} !important; }`);
        }
        return rules.join("\n");
    }
}

function fallbackFaceRules(state: PluginState, options: ApplyOptions): string[] {
    const faces = new Map<string, string>();
    for (const [target, pane] of Object.entries(state.targets)) {
        if (target === "emoji") continue;
        for (const stack of [pane.fonts, ...(pane.decoupled && pane.secondary ? [pane.secondary.fonts] : [])]) {
            const choices = target === "math" ? effectiveMathChoices(stack) : stack;
            for (const choice of choices.slice(1)) {
                const alias = fallbackAlias(choice, state.fonts);
                if (!alias || faces.has(alias) || choice.kind === "default") continue;
                let source: string;
                let variation = "";
                if (choice.kind === "imported") {
                    const url = options.fontUrls?.get(choice.id);
                    if (!url) continue;
                    source = `url(${quoteFamily(url)})`;
                    const weight = variableWeightForChoices([choice], state.fonts);
                    if (weight !== null) variation = `font-variation-settings: "wght" ${weight};`;
                } else {
                    const face = options.systemFonts?.find(font => font.family === choice.family && font.weight === choice.weight);
                    const names = new Set([face?.displayName ?? choice.displayName, choice.displayName, ...(face?.aliases ?? []), choice.family]);
                    source = [...names].map(name => `local(${quoteFamily(name)})`).join(", ");
                }
                faces.set(alias, `@font-face { font-family: ${quoteFamily(alias)}; src: ${source}; font-weight: 1 1000; ${variation} }`);
            }
        }
    }
    return [...faces.values()];
}

// Only intermediate values need an outline. At 700, buildRules already requests
// the same CSS weight as SiYuan's strong mark, including native font synthesis.
function syntheticWeightRules(state: PluginState, primary: Record<"ui" | "content" | "mono" | "math", RenderWeight>,
    monoBlock: RenderWeight, mathBlock: RenderWeight, headingStroke: boolean, mindmapStroke: boolean, mermaidStroke?: number): string[] {
    function stroke({weight, strokeEm}: RenderWeight): string | undefined {
        if (strokeEm) return `font-weight: ${weight} !important; -webkit-text-stroke-width: ${strokeEm.toFixed(6)}em;`;
    }
    const {math} = state.targets;
    const uiStroke = stroke(primary.ui);
    const contentStroke = stroke(primary.content);
    const monoStroke = stroke(primary.mono);
    const blockStroke = stroke(monoBlock);
    const mathStroke = stroke(primary.math);
    const displayStroke = stroke(mathBlock);
    const rules: string[] = [];
    const add = (selector: string, value?: string, clearInherited = false) => {
        if (value || clearInherited) rules.push(`${selector} { ${value ?? "-webkit-text-stroke-width: 0;"} }`);
    };
    add("body, button, input, select, textarea", uiStroke);
    add(".b3-typography:not(.b3-typography--default), .protyle-wysiwyg, .protyle-title", contentStroke, !!uiStroke);
    add(INLINE_CODE_WEIGHT_SELECTORS, monoStroke, !!(uiStroke || contentStroke || headingStroke || mindmapStroke));
    add(MONO_BLOCK_SELECTORS, blockStroke, !!(uiStroke || contentStroke));
    // Stroke inherits even when SiYuan explicitly sets the bold weight. A zero-specificity
    // reset blocks that inheritance without overriding the theme's own emphasis styles.
    add(`:where(.protyle-wysiwyg, .b3-typography, .protyle-title, .table__cell-rich, .mindmap-view__content) ${BOLD_MARK}`,
        undefined, !!(headingStroke || mindmapStroke || mermaidStroke || contentStroke || uiStroke || monoStroke || blockStroke));
    if (mermaidStroke || contentStroke || uiStroke) {
        add('[data-subtype="mermaid"] svg', "-webkit-text-stroke-width: 0;");
        add('[data-subtype="mermaid"] svg foreignObject', mermaidStroke ? `-webkit-text-stroke-width: ${mermaidStroke}em;` : undefined);
        if (mermaidStroke) {
            add('[data-subtype="mermaid"] svg text', `stroke: currentColor !important; stroke-width: ${mermaidStroke}em !important; paint-order: stroke fill;`);
        }
    }
    if (uiStroke || contentStroke) add(".mindmap-view", "-webkit-text-stroke-width: 0;");
    if (headingStroke || mindmapStroke) add(".katex", "-webkit-text-stroke-width: 0;");
    add(".katex, .protyle-wysiwyg [data-type=NodeHeading], .b3-typography :is(h1,h2,h3,h4,h5,h6)", undefined, !!(uiStroke || contentStroke));
    const mathRoot = math.decoupled ? ".katex:not(.katex-display .katex)" : ".katex";
    add(hasLeadingSiyuanDefault(math.fonts) ? fallbackMathSelectors(mathRoot) : safeMathSelectors(mathRoot), mathStroke);
    if (math.decoupled) add(hasLeadingSiyuanDefault(math.secondary?.fonts ?? [])
        ? fallbackMathSelectors(".katex-display .katex") : safeMathSelectors(".katex-display .katex"), displayStroke);
    return rules;
}

function isOnlySiyuanDefault(choices: FontChoice[]): boolean {
    return choices.length === 1 && choices[0].kind === "default";
}

function hasLeadingSiyuanDefault(choices: FontChoice[]): boolean {
    return choices.length > 1 && choices[0].kind === "default";
}

function effectiveMathChoices(choices: FontChoice[]): FontChoice[] {
    return choices[0]?.kind === "default" ? choices.slice(1) : choices;
}

function fallbackMathSelectors(mathRoot: string): string {
    return [".b3-typography", ".protyle-wysiwyg"]
        .map((container) => `${container} ${mathRoot} .cjk_fallback`)
        .join(",\n");
}

function safeMathSelectors(mathRoot: string): string {
    const containers = [".b3-typography", ".protyle-wysiwyg"];
    const safeGlyphs = [
        ".mord:not(.sqrt):not(.delimsizing)",
        ".mop:not(.op-symbol)",
        ".mbin",
        ".mrel",
        ".mpunct",
    ];
    return containers.flatMap((container) => safeGlyphs.map((glyph) => `${container} ${mathRoot} ${glyph}`)).join(",\n");
}

function restrictedEmojiFamilies(choices: FontChoice[], fonts: ImportedFont[], loadedIds: Set<string>, defaultFamily: string): {family: string | null; faceRules: string[]} {
    const families: string[] = [];
    const faceRules: string[] = [];
    choices.forEach((choice, index) => {
        if (choice.kind === "default") {
            families.push(defaultFamily);
            return;
        }
        if (choice.kind === "imported") {
            if (fonts.some((font) => font.id === choice.id) && loadedIds.has(choice.id)) {
                families.push(quoteFamily(emojiRuntimeFamily(choice.id)));
            }
            return;
        }
        if (choice.kind !== "system") return;
        const alias = `BFM_EMOJI_SYSTEM_${index}`;
        const sources = Array.from(new Set([choice.displayName, choice.family]))
            .map((name) => `local(${quoteFamily(name)})`)
            .join(", ");
        families.push(quoteFamily(alias));
        faceRules.push(`@font-face { font-family: ${quoteFamily(alias)}; src: ${sources}; unicode-range: ${EMOJI_UNICODE_RANGE}; }`);
    });
    return {family: families.length ? families.join(", ") : null, faceRules};
}
