import { Mark, mergeAttributes } from '@tiptap/core';

export interface DotMindLinkOptions {
  HTMLAttributes: Record<string, string>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dotmindLink: {
      setDotMindLink: (attrs: { targetTitle: string }) => ReturnType;
      unsetDotMindLink: () => ReturnType;
    };
  }
}

export const DotMindLink = Mark.create<DotMindLinkOptions>({
  name: 'dotmindLink',
  inclusive: false,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      targetTitle: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-dotmind-target') ?? element.textContent ?? '',
        renderHTML: (attributes) => ({
          'data-dotmind-target': String(attributes.targetTitle ?? ''),
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-dotmind-link]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-dotmind-link': 'true',
        class: 'dotmind-ref-link',
        title: HTMLAttributes['data-dotmind-target']
          ? `DotMind Note: ${HTMLAttributes['data-dotmind-target']} (Ctrl/Cmd+Click to open)`
          : 'DotMind Note Reference',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setDotMindLink:
        (attrs) =>
        ({ commands }) =>
          commands.setMark(this.name, attrs),
      unsetDotMindLink:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});
