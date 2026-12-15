// Reads rendered text back with each typeset expression replaced by its LaTeX source, so tests
// can assert exact figures in formulas (KaTeX keeps the source as a MathML annotation).
export function readableText(element) {
    if (!element) return undefined;
    const clone = element.cloneNode(true);
    clone.querySelectorAll('.math').forEach(function (math) {
        const annotation = math.querySelector('annotation[encoding="application/x-tex"]');
        math.replaceWith(math.ownerDocument.createTextNode(annotation ? annotation.textContent.trim() : math.textContent));
    });
    return clone.textContent.replace(/\s+/g, ' ').trim();
}
