export type ToastKind = "info" | "success" | "warning" | "error";
export interface Toast { id: number; kind: ToastKind; title: string; text?: string; action?: { label: string; run: () => void } }

class Toasts {
  items = $state<Toast[]>([]);
  #id = 0;
  show(kind: ToastKind, title: string, text?: string, action?: Toast["action"], ms = 4500) {
    const t: Toast = { id: ++this.#id, kind, title, text, action };
    this.items = [...this.items, t];
    if (ms > 0) setTimeout(() => this.dismiss(t.id), ms);
  }
  dismiss(id: number) { this.items = this.items.filter((t) => t.id !== id); }
}

export const toasts = new Toasts();
