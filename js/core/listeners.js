// Tiny listener registry so every system can remove the listeners it added.
// Every system that registers DOM listeners does it through its own registry, so it can remove them again.
export function createListeners() {
    const entries = [];
    return {
        on(target, type, handler, options) {
            target.addEventListener(type, handler, options);
            entries.push({ target, type, handler, options });
        },
        removeAll() {
            while (entries.length) {
                const e = entries.pop();
                e.target.removeEventListener(e.type, e.handler, e.options);
            }
        }
    };
}
