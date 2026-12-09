import { execFile } from 'node:child_process';
import { access, constants, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const byteLimit = 16 * 1024 * 1024;
const readerNames = ['python3', 'pdftotext', 'pdftoppm', 'tesseract'];
const binaries = new Map();
function binary(name) {
    if (!binaries.has(name))
        binaries.set(name, (async () => {
            for (const folder of ['/usr/bin', '/opt/homebrew/bin', '/usr/local/bin']) {
                const path = join(folder, name);
                try {
                    await access(path, constants.X_OK);
                    return path;
                }
                catch { /* Try the next installation directory. */ }
            }
        })());
    return binaries.get(name);
}
export async function missingReaders() {
    const paths = await Promise.all(readerNames.map(binary));
    return readerNames.filter((_, i) => !paths[i]);
}
let active = 0;
const waiting = new Set();
async function reserve(signal) {
    signal.throwIfAborted();
    if (active < 2)
        active++;
    else
        await new Promise((resolve, reject) => {
            const take = () => { signal.removeEventListener('abort', cancel); resolve(); };
            const cancel = () => { waiting.delete(take); reject(signal.reason); };
            waiting.add(take);
            signal.addEventListener('abort', cancel, { once: true });
        });
    return () => {
        const next = waiting.values().next().value;
        if (next) {
            waiting.delete(next);
            next();
        }
        else
            active--;
    };
}
let languages;
// Read the main document body in paragraph order, including table cells.
const docxText = `
import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as package:
    item = package.getinfo('word/document.xml')
    if item.file_size > 4 * 1024 * 1024:
        sys.exit(1)
    document = ET.fromstring(package.read(item))
ns = document.tag.partition('}')[0] + '}'
for paragraph in document.iter(ns + 'p'):
    print(''.join(node.text or '' for node in paragraph.iter(ns + 't')))
`;
// Only immutable objects supplied by the collector can reach this reader.
// External utilities receive private temporary paths and fixed argument arrays.
export function attachmentReader(store, parentSignal, describe, externalReaders = false) {
    return async (block, page, question, signal = parentSignal) => {
        signal.throwIfAborted();
        if (!store || block.attachment.bytes > byteLimit)
            return;
        // Treat a missing stored object as unavailable. A failed model call is a
        // failed run and must be retryable without consuming the cursor.
        if (block.type === 'image' && describe) {
            try {
                await store.readImage(block.attachment, signal);
            }
            catch {
                signal.throwIfAborted();
                return;
            }
            return { text: await describe(block, question, signal), kind: 'assistant' };
        }
        const options = { signal, timeout: 10000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' };
        const run = async (name, args, opts) => {
            const path = await binary(name);
            if (!path)
                throw new Error('Unavailable attachment reader: ' + name);
            return execute(path, args, opts);
        };
        let release;
        let directory;
        try {
            let docx = false;
            let data;
            if (block.type === 'image') {
                data = Buffer.from((await store.readImage(block.attachment, signal)).data);
            }
            else {
                const chunks = [];
                let size = 0;
                for await (const chunk of store.readFileStream(block.attachment, signal)) {
                    size += chunk.byteLength;
                    if (size > byteLimit)
                        return;
                    chunks.push(chunk);
                }
                data = Buffer.concat(chunks);
                docx = data.length >= 2 && data.readUInt16LE(0) === 0x4b50 && block.attachment.name?.toLowerCase().endsWith('.docx') === true;
                if (!docx && !data.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
                    if (data.includes(0))
                        return;
                    return { text: new TextDecoder('utf-8', { fatal: true }).decode(data), kind: 'tool' };
                }
            }
            if (!externalReaders)
                return;
            release = await reserve(signal);
            signal.throwIfAborted();
            directory = await mkdtemp(join(tmpdir(), 'dreaming-attachment-'));
            const input = join(directory, 'input');
            await writeFile(input, data, { mode: 0o600, signal });
            if (docx) {
                const { stdout } = await run('python3', ['-I', '-X', 'utf8', '-c', docxText, input], options);
                if (stdout.trim())
                    return { text: stdout, kind: 'tool' };
                return;
            }
            let raster = input;
            if (block.type === 'file') {
                const pages = ['-f', String(page), '-l', String(page)];
                const { stdout } = await run('pdftotext', [...pages, '-layout', input, '-'], options);
                if (stdout.trim())
                    return { text: stdout, kind: 'tool' };
                const output = join(directory, 'page');
                await run('pdftoppm', [...pages, '-scale-to', '1800', '-singlefile', '-png', input, output], options);
                raster = output + '.png';
            }
            if (!languages) {
                const available = (await run('tesseract', ['--list-langs'], options)).stdout.split(/\s+/);
                languages = ['eng', 'chi_sim', 'chi_tra'].filter(lang => available.includes(lang));
            }
            const args = [raster, 'stdout'];
            if (languages.length)
                args.push('-l', languages.join('+'));
            const { stdout } = await run('tesseract', args, options);
            if (stdout.trim())
                return { text: stdout, kind: 'tool' };
        }
        catch {
            signal.throwIfAborted();
            // Missing objects, unsupported formats, and unavailable readers have no citable text.
        }
        finally {
            release?.();
            if (directory)
                await rm(directory, { recursive: true, force: true });
        }
    };
}
//# sourceMappingURL=attachment-reader.js.map