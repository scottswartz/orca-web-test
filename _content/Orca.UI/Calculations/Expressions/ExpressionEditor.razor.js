// The expression editor (phase 4): Monaco's AMD build, vendored in Orca.UI/wwwroot/lib/monaco-editor, loaded the first
// time an editor is shown. The "orca-expr" language is registered once: highlighting here, and completions, signature
// help and hovers answered by .NET (ExpressionEditor.razor.cs, which asks ExpressionLanguageService)

const LANGUAGE = 'orca-expr';
const editors = new Map();      // id -> { editor, model, dotnet, timer }
const byModel = new Map();      // model uri -> .NET reference, for the providers
let loading = null;
let nextId = 1;

// Monaco once, with the language registered. Its loader adds a global AMD define; define.amd is hidden afterwards so
// other scripts that check for it (UMD bundles) don't register themselves as AMD modules instead of globals
function loadMonaco(functions) {
    if (loading)
        return loading;
    loading = new Promise((resolve, reject) => {
        const base = new URL('_content/Orca.UI/lib/monaco-editor/vs', document.baseURI).href;
        const start = () => {
            window.require.config({ paths: { vs: base } });
            window.require(['vs/editor/editor.main'], () => {
                if (window.define && window.define.amd)
                    delete window.define.amd;
                register(window.monaco, functions);
                resolve(window.monaco);
            }, reject);
        };
        if (window.monaco) {
            resolve(window.monaco);
            return;
        }
        const script = document.createElement('script');
        script.src = base + '/loader.js';
        script.onload = start;
        script.onerror = () => reject(new Error('Monaco could not be loaded'));
        document.head.appendChild(script);
    });
    loading.catch(() => { loading = null; });
    return loading;
}

const KINDS = {
    Function: 'Function', CanChannel: 'Field', Expression: 'Value', Counter: 'Value', Toggle: 'Value', OnOffState: 'Value', BuiltInChannel: 'Value', Timer: 'Value', GaugeStatus: 'Value', AggregateFunction: 'Value', Table: 'Value', Setting: 'Value', Constant: 'Constant',
    Enum: 'Enum', EnumEntry: 'EnumMember', Keyword: 'Keyword', Unit: 'Unit'
};

function register(monaco, functions) {
    monaco.languages.register({ id: LANGUAGE });
    monaco.languages.setLanguageConfiguration(LANGUAGE, {
        brackets: [['(', ')']],
        autoClosingPairs: [{ open: '(', close: ')' }],
        surroundingPairs: [{ open: '(', close: ')' }],
        wordPattern: /[A-Za-z_][\w]*/
    });
    monaco.languages.setMonarchTokensProvider(LANGUAGE, {
        ignoreCase: true,
        functions: functions || [],
        tokenizer: {
            root: [
                [/\s+/, 'white'],
                [/0[xX][0-9a-fA-F]+/, 'number.hex'],
                [/(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/, 'number'],
                [/(\.)(true|false)\b/, ['delimiter', 'identifier']],
                [/(true|false)\b/, 'keyword'],
                [/[A-Za-z_]\w*(?=\s*\()/, { cases: { '@functions': 'predefined', '@default': 'identifier' } }],
                [/[A-Za-z_]\w*/, 'identifier'],
                [/[()]/, '@brackets'],
                [/[,.]/, 'delimiter'],
                [/[+\-*\/%&|^~!<>=?:]/, 'operator']
            ]
        }
    });

    monaco.languages.registerCompletionItemProvider(LANGUAGE, {
        triggerCharacters: ['.'],
        provideCompletionItems: async (model, position) => {
            const dotnet = byModel.get(model.uri.toString());
            if (!dotnet)
                return { suggestions: [] };
            const result = await dotnet.invokeMethodAsync('GetCompletions', model.getValue(), model.getOffsetAt(position));
            const from = model.getPositionAt(result.replaceStart);
            const to = model.getPositionAt(result.replaceStart + result.replaceLength);
            const range = new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column);
            return {
                suggestions: result.items.map(i => ({
                    label: { label: i.label, description: i.detail },
                    kind: monaco.languages.CompletionItemKind[KINDS[i.kind] || 'Text'],
                    insertText: i.insertText,
                    insertTextRules: i.isSnippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
                    documentation: i.documentation,
                    sortText: i.sortText,
                    filterText: i.label,
                    range
                }))
            };
        }
    });

    monaco.languages.registerSignatureHelpProvider(LANGUAGE, {
        signatureHelpTriggerCharacters: ['(', ','],
        signatureHelpRetriggerCharacters: [','],
        provideSignatureHelp: async (model, position) => {
            const dotnet = byModel.get(model.uri.toString());
            if (!dotnet)
                return null;
            const help = await dotnet.invokeMethodAsync('GetSignatureHelp', model.getValue(), model.getOffsetAt(position));
            if (!help)
                return null;
            return {
                value: {
                    signatures: [{ label: help.label, documentation: help.documentation, parameters: help.parameters.map(p => ({ label: p })) }],
                    activeSignature: 0,
                    activeParameter: help.activeParameter
                },
                dispose: () => { }
            };
        }
    });

    monaco.languages.registerHoverProvider(LANGUAGE, {
        provideHover: async (model, position) => {
            const dotnet = byModel.get(model.uri.toString());
            if (!dotnet)
                return null;
            const hover = await dotnet.invokeMethodAsync('GetHover', model.getValue(), model.getOffsetAt(position));
            if (!hover)
                return null;
            const from = model.getPositionAt(hover.start);
            const to = model.getPositionAt(hover.start + hover.length);
            return { range: new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column), contents: [{ value: hover.markdown }] };
        }
    });
}

// Makes an editor in host; null if Monaco can't be loaded (the component falls back to a text box)
// compact: a one-line cell (the If / Else blocks), its line centred in a short box. singleLine: Enter leaves it
export async function create(host, dotnet, text, functions, readOnly, compact, singleLine) {
    let monaco;
    try {
        monaco = await loadMonaco(functions);
    } catch {
        return null;
    }
    const id = nextId++;
    const model = monaco.editor.createModel(text || '', LANGUAGE);
    const editor = monaco.editor.create(host, {
        model,
        readOnly: !!readOnly,
        minimap: { enabled: false },
        lineNumbers: 'off',
        glyphMargin: false,
        folding: false,
        lineDecorationsWidth: 6,
        lineNumbersMinChars: 0,
        renderLineHighlight: 'none',
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollBeyondLastLine: false,
        wordWrap: singleLine ? 'off' : 'on',
        automaticLayout: true,
        fixedOverflowWidgets: true,
        fontSize: 14,
        lineHeight: compact ? 18 : 0,
        padding: compact ? { top: 4, bottom: 4 } : {},
        tabSize: 2,
        wordBasedSuggestions: 'off',
        quickSuggestions: { other: true, comments: false, strings: false },
        suggest: { showWords: false, showIcons: true, preview: true },
        scrollbar: { vertical: 'auto', horizontal: 'hidden', alwaysConsumeMouseWheel: false }
    });
    const entry = { editor, model, dotnet, timer: 0 };
    editors.set(id, entry);
    byModel.set(model.uri.toString(), dotnet);

    // Typing is checked after a short pause; leaving the editor commits the text
    model.onDidChangeContent(() => {
        if (entry.settingValue)
            return;
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => dotnet.invokeMethodAsync('OnTextChanged', model.getValue()), 150);
    });
    editor.onDidBlurEditorText(() => {
        clearTimeout(entry.timer);
        dotnet.invokeMethodAsync('OnCommitted', model.getValue());
    });

    // Not while Enter picks a suggestion
    if (singleLine)
        editor.addAction({
            id: 'orca-expr-done',
            label: 'Done',
            keybindings: [monaco.KeyCode.Enter],
            precondition: '!suggestWidgetVisible',
            run: () => document.activeElement?.blur()
        });

    // Go To Definition, in the right-click menu (a right-click puts the cursor on the word) and on F12: .NET opens what the
    // name at the cursor stands for (a CAN channel's receive link, an expression, a constant, a value table)
    editor.addAction({
        id: 'orca-expr-go-to-definition',
        label: 'Go To Definition',
        keybindings: [monaco.KeyCode.F12],
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 1,
        run: ed => {
            const position = ed.getPosition();
            if (!position)
                return;
            clearTimeout(entry.timer);
            dotnet.invokeMethodAsync('GoToDefinition', model.getValue(), model.getOffsetAt(position));
        }
    });
    return id;
}

// The text from .NET (a rename rewrote it, say), when it differs from what's shown
export function setValue(id, text) {
    const entry = editors.get(id);
    if (!entry || entry.model.getValue() === (text || ''))
        return;
    entry.settingValue = true;
    try {
        entry.model.pushEditOperations([], [{ range: entry.model.getFullModelRange(), text: text || '' }], () => null);
    } finally {
        entry.settingValue = false;
    }
}

// Squiggles for the compiler's problems: [{ start, length, message, isError }]
export function setMarkers(id, problems) {
    const entry = editors.get(id);
    if (!entry)
        return;
    const monaco = window.monaco;
    const length = entry.model.getValueLength();
    const markers = (problems || []).map(p => {
        // A zero-width problem (missing operand at the end, say) marks the character before it
        let start = Math.min(p.start, length);
        let end = Math.min(p.start + Math.max(p.length, 1), length);
        if (end <= start && start > 0)
            start--;
        const from = entry.model.getPositionAt(start);
        const to = entry.model.getPositionAt(Math.max(end, start + 1));
        return {
            startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column,
            message: p.message,
            severity: p.isError ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning
        };
    });
    monaco.editor.setModelMarkers(entry.model, 'orca', markers);
}

// Puts text at the cursor (or over the selection), from the lookups; functions go inside their parentheses
export function insert(id, text) {
    const entry = editors.get(id);
    if (!entry)
        return;
    const editor = entry.editor;
    const selection = editor.getSelection();
    editor.executeEdits('lookup', [{ range: selection, text, forceMoveMarkers: true }]);
    if (text.endsWith('()')) {
        const position = editor.getPosition();
        editor.setPosition({ lineNumber: position.lineNumber, column: position.column - 1 });
    }
    editor.focus();
}

// The text as it is now, before the pause that sends it (a block button clicked straight after typing)
export function getValue(id) {
    return editors.get(id)?.model.getValue() ?? null;
}

export function focus(id) {
    editors.get(id)?.editor.focus();
}

export function dispose(id) {
    const entry = editors.get(id);
    if (!entry)
        return;
    clearTimeout(entry.timer);
    byModel.delete(entry.model.uri.toString());
    entry.editor.dispose();
    entry.model.dispose();
    editors.delete(id);
}
