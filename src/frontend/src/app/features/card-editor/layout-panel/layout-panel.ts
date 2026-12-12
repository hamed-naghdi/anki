import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { GripVertical } from '@primeicons/angular/grip-vertical';
import { Image as ImageIcon } from '@primeicons/angular/image';
import { Plus } from '@primeicons/angular/plus';
import { Times } from '@primeicons/angular/times';
import { VolumeUp } from '@primeicons/angular/volume-up';
import { TreeDragDropService, type TreeNode } from 'primeng/api';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Textarea } from 'primeng/textarea';
import { Tree } from 'primeng/tree';
import type { TreeNodeDropEvent } from 'primeng/types/tree';
import {
  fieldText,
  sourcePath,
  type CardField,
  type ImageField,
  type ImageWidth,
  type LayoutGroup,
  type RichTextField,
} from '../../../card/card-field';
import { clampPercent } from '../../../card/card-image';
import { voicesFor } from '../../../card/tts';
import { extendRtlSelection } from '../../../core/browser/rtl-selection';
import { fromTreeNodes, groupLabel, isValidDrop, toTreeNodes } from '../card-layout';
import { CardEditorStore, type CardSide } from '../card-editor.store';

/** One side's card as a drag-and-drop list of the groups and fields it's arranged in. */
@Component({
  selector: 'app-layout-panel',
  imports: [
    Tree,
    ButtonDirective,
    InputText,
    Textarea,
    GripVertical,
    ImageIcon,
    Plus,
    Times,
    VolumeUp,
  ],
  templateUrl: './layout-panel.html',
  // p-tree's draggableNodes/droppableNodes silently do nothing without a TreeDragDropService in
  // scope - PrimeNG injects it as optional, but drag-and-drop can't work without it.
  providers: [TreeDragDropService],
  // PrimeNG's .p-tree-node-label keeps its flex-item default (flex: 0 1 auto), so a node template's
  // w-full only fills that shrink-wrapped box, not the row - which squeezes the rich-text
  // textareas. It's rendered by p-tree's own template, so it's only reachable via ::ng-deep.
  styles: `
    :host ::ng-deep .p-tree-node-label {
      flex: 1 1 auto;
      min-width: 0;
    }
  `,
  // The middle column (xl). The host stretches to the row's full height so its divider runs the
  // whole way down; the content inside (layout-panel.html) sticks to the top of the viewport, so the
  // items stay in view while the results grow, scrolling on its own if taller than the screen. The
  // padding is on the host, like the other two columns', so flex-1 gives all three the same width.
  host: {
    class:
      'min-w-0 border-t border-surface-200 p-4 xl:flex-1 xl:border-t-0 xl:border-r dark:border-surface-700',
    '(window:paste)': 'onPaste($event)',
  },
})
export class LayoutPanel {
  readonly side = input.required<CardSide>();

  protected readonly store = inject(CardEditorStore);
  protected readonly state = computed(() => this.store.sides[this.side()]);

  /**
   * The layout as p-tree nodes - a throwaway view rebuilt from the layout on every change. A drop
   * is the one place p-tree rearranges these nodes itself (see onDrop).
   */
  protected readonly nodes = computed(() =>
    toTreeNodes(this.state().layout(), this.state().expandedGroups()),
  );

  protected groupLabel(group: LayoutGroup): string {
    return groupLabel(group, this.state().layout().indexOf(group));
  }

  protected fieldLabel(field: CardField): string {
    if (field.kind === 'richText') return 'Custom text';
    if (field.kind === 'image') return 'Picture';
    return sourcePath(field);
  }

  /** The voices this card's language offers - English has US and UK, others their default. */
  protected readonly voices = computed(() => voicesFor(this.store.query().language));

  protected readonly fieldText = fieldText;
  protected readonly grip = 'size-3.5 shrink-0 cursor-grab text-(--p-text-muted-color)';
  protected readonly iconButton =
    'shrink-0 rounded p-1 text-(--p-text-muted-color) hover:bg-black/10 dark:hover:bg-white/20';
  protected readonly ttsOn =
    'bg-(--p-primary-color) text-(--p-primary-contrast-color) ring-transparent';
  protected readonly ttsOff =
    'ring-black/15 hover:bg-black/5 dark:ring-white/20 dark:hover:bg-white/10';

  protected readonly widthModes: { mode: ImageWidth['mode']; label: string; title: string }[] = [
    { mode: 'original', label: 'Original', title: 'Its own size (never wider than the card)' },
    { mode: 'full', label: 'Full width', title: 'As wide as the card' },
    { mode: 'percent', label: '%', title: 'A percentage of the card’s width' },
  ];

  /** Pictures are being dragged over the panel from outside the page. */
  protected readonly filesOver = signal(false);
  protected readonly dropTarget =
    'rounded outline-2 outline-offset-4 outline-dashed outline-(--p-primary-color)';

  constructor() {
    // Listened to in the capture phase, so a file dropped onto the list never reaches p-tree's own
    // drag-and-drop handlers (they only expect its rows). Anything that isn't files goes on to them.
    const host: HTMLElement = inject(ElementRef).nativeElement;
    let depth = 0;
    const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
    host.addEventListener(
      'dragenter',
      (event) => {
        if (!hasFiles(event)) return;
        depth++;
        this.filesOver.set(true);
      },
      true,
    );
    host.addEventListener(
      'dragleave',
      (event) => {
        if (!hasFiles(event)) return;
        depth = Math.max(0, depth - 1);
        if (!depth) this.filesOver.set(false);
      },
      true,
    );
    host.addEventListener(
      'dragover',
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer!.dropEffect = 'copy';
      },
      true,
    );
    host.addEventListener(
      'drop',
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        depth = 0;
        this.filesOver.set(false);
        this.addImages(event.dataTransfer!.files);
      },
      true,
    );
  }

  protected onImagesPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addImages(input.files);
    // So picking the same file again still fires a change.
    input.value = '';
  }

  /**
   * A picture pasted anywhere on the page (a screenshot, an image copied in the browser) goes onto
   * the side being edited. Not while typing in a field: a paste there is that field's.
   */
  protected onPaste(event: ClipboardEvent): void {
    if (this.store.activeSide() !== this.side() || isEditable(event.target)) {
      return;
    }
    const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith('image/'),
    );
    if (files.length) {
      event.preventDefault();
      void this.store.addImages(this.side(), files);
    }
  }

  // Anything that isn't a picture is reported by addImages, not silently skipped.
  private addImages(files: FileList | null): void {
    if (files?.length) {
      void this.store.addImages(this.side(), [...files]);
    }
  }

  protected setWidthMode(field: ImageField, mode: ImageWidth['mode']): void {
    field.width.update((width) => {
      if (mode !== 'percent') return { mode };
      // Picking % again keeps the current percentage.
      return width.mode === 'percent' ? width : { mode, percent: 50 };
    });
  }

  protected setPercent(field: ImageField, event: Event): void {
    const input = event.target as HTMLInputElement;
    const percent = clampPercent(input.valueAsNumber);
    field.width.set({ mode: 'percent', percent });
    // A typed 300 (or nothing) is shown as what it became, even when that didn't change the value.
    input.value = String(percent);
  }

  protected setAlt(field: ImageField, event: Event): void {
    field.alt.set((event.target as HTMLInputElement).value);
  }

  // With [validateDrop], p-tree only rearranges its nodes once `accept()` is called - so vet the
  // drop against the layout's rules first, let p-tree apply it (it alone knows whether a "between"
  // drop landed before or after its target), then read the new arrangement back.
  protected onDrop({ dragNode, dropNode, dropPoint, accept }: TreeNodeDropEvent): void {
    if (!dragNode?.key || !dropNode?.key || !dropPoint || !accept) {
      return;
    }
    const drop = { dragKey: dragNode.key, targetKey: dropNode.key, point: dropPoint };
    if (isValidDrop(this.state().layout(), drop)) {
      accept();
      this.state().layout.set(fromTreeNodes(this.nodes()));
    }
  }

  protected setExpanded(node: TreeNode | undefined, expanded: boolean): void {
    const key = node?.key;
    if (key) {
      this.state().expandedGroups.update((keys) => {
        const next = new Set(keys);
        if (expanded) next.add(key);
        else next.delete(key);
        return next;
      });
    }
  }

  protected toggleTts(field: RichTextField, locale: string): void {
    // Kept in the language's voice order (US before UK), whatever order they were clicked in.
    field.tts.update((locales) => {
      const next = locales.includes(locale)
        ? locales.filter((l) => l !== locale)
        : [...locales, locale];
      const order = this.voices().map((voice) => voice.locale);
      return next.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    });
  }

  /**
   * Shift+Left/Right in an RTL textarea - see extendRtlSelection. Returns nothing on purpose: an
   * Angular event handler that returns false has its event's default prevented, which would block
   * every other key from typing or moving the caret.
   */
  protected onRichTextKeydown(field: RichTextField, event: KeyboardEvent): void {
    if (field.direction === 'rtl') extendRtlSelection(event);
  }

  /**
   * Firefox won't let a click move the caret or clear a selection in a textarea inside a
   * draggable="true" element, and the draggable="false" on our own wrapper doesn't override p-tree's
   * draggable row for it. So the row stops being draggable while its textarea is in use, and is
   * draggable again once focus leaves.
   */
  protected setRowDraggable(event: Event, draggable: boolean): void {
    const row = (event.currentTarget as HTMLElement).closest('.p-tree-node-content');
    row?.setAttribute('draggable', String(draggable));
  }

  protected editRichText(field: RichTextField, event: Event): void {
    field.html.set((event.target as HTMLTextAreaElement).value);
  }
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
  );
}
