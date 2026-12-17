// Accept prose and Markdown around a single bounded JSON object or array.
export function modelJson(text, limit) {
    if (text.length > limit)
        throw new SyntaxError('Model output exceeds its character budget');
    const start = text.search(/[[{]/);
    if (start < 0)
        throw new SyntaxError('Missing JSON value');
    let depth = 0, quoted = false, escaped = false;
    for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (escaped)
                escaped = false;
            else if (c === '\\')
                escaped = true;
            else if (c === '"')
                quoted = false;
        }
        else if (c === '"')
            quoted = true;
        else if (c === '{' || c === '[')
            depth++;
        else if ((c === '}' || c === ']') && --depth === 0) {
            if (/[[{]/.test(text.slice(i + 1)))
                throw new SyntaxError('Ambiguous JSON response');
            return JSON.parse(text.slice(start, i + 1));
        }
    }
    throw new SyntaxError('Incomplete JSON response');
}
//# sourceMappingURL=model-json.js.map