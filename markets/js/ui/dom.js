// Minimal element builder. Text is always set through textContent, never innerHTML.
export function h(tag, attributes, children) {
    const element = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function (name) {
        const value = attributes[name];
        if (value === null || value === undefined || value === false) return;
        if (name === 'text') element.textContent = value;
        else if (name === 'className') element.className = value;
        else if (name === 'hidden') element.hidden = Boolean(value);
        else if (name === 'dataset') Object.assign(element.dataset, value);
        else element.setAttribute(name, value === true ? '' : String(value));
    });
    (children || []).forEach(function (child) {
        if (child === null || child === undefined || child === false) return;
        element.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return element;
}

export function clear(element) {
    while (element.firstChild) element.removeChild(element.firstChild);
}
