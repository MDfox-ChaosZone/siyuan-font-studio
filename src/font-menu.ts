import {ImportedFontGroup, isItalicFont, SystemFontFamilyGroup} from "./font-utils";
import {ImportedFont} from "./types";
import {startingWeight} from "./weight-controls";
import {escapeHtml} from "./html";

export function preferredImportedFont(fonts: ImportedFont[]): ImportedFont {
    const upright = fonts.filter(font => !isItalicFont(font));
    const candidates = upright.length ? upright : fonts;
    return candidates.find(font => (font.fontWeight || 400) === 400) || candidates[0];
}

interface MenuOption {
    value: string;
    label: string;
    searchText: string;
    family?: string;
    importedId?: string;
    weight?: number;
    weightCount?: number;
    variableWeight?: boolean;
}

export function fontMenuGroups(followLabel: string, imported: ImportedFontGroup[], system: SystemFontFamilyGroup[]) {
    const defaults: MenuOption[] = [{value: "default", label: followLabel, searchText: followLabel.toLocaleLowerCase()}];
    const local = imported.map((group): MenuOption => {
        const font = preferredImportedFont(group.fonts);
        return {
            value: `imported:${font.id}`, label: group.familyName, importedId: font.id,
            searchText: [group.familyName, ...group.fonts.map(item => item.originalName)].join(" ").toLocaleLowerCase(),
            weight: startingWeight(font), weightCount: group.fonts.length, variableWeight: Boolean(font.variationAxes?.wght),
        };
    });
    const installed = system.map((group): MenuOption => ({
        value: `system:${group.preferred.index}`, label: group.displayName, searchText: group.searchText,
        family: group.family, weight: group.preferred.font.weight, weightCount: group.fonts.length,
    }));
    return {defaultFonts: defaults, importedFonts: local, systemFonts: installed};
}

export function fontMenuHtml(groups: ReturnType<typeof fontMenuGroups>, selected: Map<string, number>,
    query: string, i18n: Record<string, string>): string {
    const needle = query.trim().toLocaleLowerCase();
    const optionHtml = (option: MenuOption) => {
        const order = selected.get(option.value);
        const preview = option.importedId ? ` data-preview-font-id="${escapeHtml(option.importedId)}"`
            : option.family ? ` data-preview-family="${escapeHtml(option.family)}"` : "";
        const weight = option.weight ? ` data-preview-weight="${option.weight}"` : "";
        const note = option.variableWeight ? i18n.variableWeight
            : (option.weightCount || 0) > 1 ? (option.importedId ? i18n.fontVariantsCount : i18n.fontWeightsCount).replace("${count}", String(option.weightCount)) : "";
        return `<button type="button" class="bfm-font-option${order ? " bfm-font-option--selected" : ""}" data-font-value="${escapeHtml(option.value)}" aria-pressed="${Boolean(order)}">
  <span class="bfm-font-option__main"><span class="bfm-font-option__label"${preview}${weight}>${escapeHtml(option.label)}</span>${note ? `<small class="bfm-font-option__weights">${escapeHtml(note)}</small>` : ""}</span>
  <span class="bfm-font-option__selection"><span class="bfm-font-option__order">${order ?? ""}</span><span class="bfm-font-option__check" aria-hidden="true">${order ? "✓" : ""}</span></span>
</button>`;
    };
    const html = Object.entries(groups).map(([name, options]) => {
        const matches = needle ? options.filter(option => option.searchText.includes(needle)) : options;
        return matches.length ? `<section class="bfm-font-group"><small>${escapeHtml(i18n[name])}</small>${matches.map(optionHtml).join("")}</section>` : "";
    }).join("");
    return html || `<p class="bfm-font-menu__empty" role="status">${escapeHtml(i18n.noMatchingFonts)}</p>`;
}

export function positionFontMenu(menu: HTMLElement): void {
    const root = menu.closest<HTMLElement>(".bfm-manager")!;
    const bounds = root.getBoundingClientRect();
    const anchor = menu.parentElement!.getBoundingClientRect();
    const above = anchor.top - bounds.top;
    const below = bounds.bottom - anchor.bottom;
    const upward = below < 330 && above > below;
    menu.classList.toggle("bfm-font-menu--above", upward);
    menu.style.maxHeight = `${Math.max(150, (upward ? above : below) - 12)}px`;
}

export function handleFontMenuKey(event: KeyboardEvent, close: () => void): void {
    if (event.isComposing) return;
    const menu = event.currentTarget as HTMLElement;
    const input = menu.querySelector("input")!;
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        menu.parentElement?.querySelector("button")?.focus({preventScroll: true});
        return;
    }
    if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        menu.querySelector<HTMLButtonElement>("[data-font-value]")?.click();
        return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [input, ...menu.querySelectorAll<HTMLButtonElement>("[data-font-value]")];
    const index = items.findIndex(item => item === event.target);
    items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
}
