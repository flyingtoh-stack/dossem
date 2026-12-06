declare module 'pagedjs' {
  export class Previewer {
    preview(content: DocumentFragment | HTMLElement, stylesheets: (string | Record<string, string>)[], renderTo: HTMLElement): Promise<{ total: number }>;
    polisher: { destroy(): void };
  }
}
