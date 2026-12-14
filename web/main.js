import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const base = path => path.slice(path.lastIndexOf("/") + 1);
const parent = path => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const inside = (path, dir) => path === dir || path.startsWith(dir + "/");
function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
}
function button(label, action, title = label) {
    const b = el("button", label);
    b.type = "button";
    b.title = title;
    b.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        action();
    };
    return b;
}
async function request(data) {
    const res = await api.fetchApi("/workflow-folders", data ? {
        method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(data)
    } : {cache:"no-store"});
    if (!res.ok) throw Error((await res.text()).slice(0, 180) || res.statusText);
    return res.json();
}

function control(label, icon, action) {
    const b = button("", action, label);
    b.className = "wff-control";
    b.setAttribute("aria-label", label);
    b.append(el("i", "", "icon-[lucide--" + icon + "]"));
    for (const event of ["pointerdown","mousedown","dblclick","keydown","keyup"])
        b.addEventListener(event, e => e.stopPropagation());
    return b;
}

function mount(browse) {
    const searching = browse.matches(".comfyui-workflows-search-panel");
    const picker = searching ? el("div","Drop here to choose a folder…","wff-picker") : null;
    const expanded = new Set();
    let folders = [], empty = new Map(), version = 0;
    const rootButton = control("New folder", "folder-plus", () => edit("create", ""));
    rootButton.append(" New folder");

    async function refresh() {
        const id = ++version;
        const listing = await request();
        if (id !== version) return;
        folders = listing.folders;
        empty = new Map();
        for (const dir of listing.empty) {
            const key = parent(dir);
            if (!empty.has(key)) empty.set(key, []);
            empty.get(key).push(dir);
        }
        decorate();
    }

    function notify(detail, severity = "error") {
        const toast = app.extensionManager?.toast;
        if (toast?.add) toast.add({severity,summary:"Workflow folders",detail,life:4500});
        else alert(detail);
    }

    let movingFile = false;
    async function moveFile(path, folder, batch = false) {
        if (parent(path) === folder) return;
        if (movingFile) throw Error("Wait for the previous move to finish.");
        movingFile = true;
        try {
            const store = app.extensionManager?.workflow;
            const source = "workflows/" + path;
            const dest = "workflows/" + [folder,base(path)].filter(Boolean).join("/");
            if (!Array.isArray(store?.openWorkflows)) throw Error("Unable to check open workflows.");
            const check = () => {
                if (store.isBusy || store.isSyncLoading) throw Error("ComfyUI is busy. Try again shortly.");
                if (store.openWorkflows.some(w => w.path === dest))
                    throw Error("A tab already uses that destination.");
            };
            check();
            const workflow = store.persistedWorkflows?.find(w => w.path === source);
            if (workflow && typeof store.renameWorkflow === "function" && !/%[0-9a-f]{2}/i.test(source + dest)) {
                // Check links and collisions, then let the native store move the file,
                // tab, draft, thumbnail and bookmark together. Never retry on failure.
                await request({op:"check",path,folder});
                check();
                if (workflow.path !== source || workflow.isTemporary ||
                    store.openWorkflows.some(w => w.path === source && w !== workflow))
                    throw Error("Workflow changed. Refresh Browse before moving it.");
                const result = await store.renameWorkflow(workflow,dest);
                if (result === false || workflow.path !== dest)
                    throw Error("ComfyUI could not claim the destination. Check for a conflicting workflow or draft.");
                if (result === "bookmarks-not-updated") notify("Moved. Please update the bookmark.","warn");
            } else {
                if (store.openWorkflows.some(w => w.path === source))
                    throw Error("Save and close this workflow first. Native move is unavailable.");
                if (store.bookmarkedWorkflows?.some(w => w.path === source))
                    throw Error("Remove the bookmark before moving this workflow on this frontend.");
                await request({op:"move",path,folder});
                try { await store.syncWorkflows(); }
                catch { notify("Moved. Refresh the Workflows tab.","warn"); }
            }
            if (batch) return;
            clearSelection();
            try { await refresh(); }
            catch { notify("Moved. Refresh the Workflows tab.","warn"); }
        } finally { movingFile = false; }
    }

    function directMove(path,folder) {
        moveFile(path,folder).catch(err => notify(err.message));
    }

    const events = new AbortController();
    const capture = {capture:true,signal:events.signal};
    const rowSelector = '[role="treeitem"],.wff-empty';
    function rowInfo(target) {
        const row = target.closest?.(rowSelector);
        const group = row?.querySelector(".wff-tools");
        if (group && browse.contains(row))
            return {row,path:group.dataset.path,folder:group.dataset.folder === "true"};
    }

    // Store full relative paths so identical filenames remain independent.
    const selected = new Set();
    function paint() {
        for (const row of browse.querySelectorAll('[role="treeitem"]')) {
            const info = rowInfo(row);
            row.toggleAttribute("data-wff-selected", !!info && !info.folder && selected.has(info.path));
        }
    }
    function clearSelection() {
        if (!selected.size) return;
        selected.clear();
        paint();
    }
    function selectionClick(e) {
        if (e.button !== 0 || e.target.closest("button,input,select,.node-actions")) return;
        const info = rowInfo(e.target);
        if (!info || info.folder) return;
        if (!(e.ctrlKey || e.metaKey)) {
            if (e.type === "click") clearSelection();
            return;
        }
        e.stopImmediatePropagation();
        if (e.type !== "click") return;
        e.preventDefault();
        if (!selected.delete(info.path)) selected.add(info.path);
        paint();
    }
    for (const event of ["pointerdown","mousedown","mouseup","click","dblclick"])
        browse.addEventListener(event,selectionClick,capture);
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && e.isTrusted && !document.querySelector('dialog[open],[role="menu"][data-state="open"]'))
            clearSelection();
    },capture);
    browse.closest(".workflows-sidebar-tab")?.addEventListener("input",clearSelection,capture);

    async function batchMove(paths,folder,progress) {
        const failures = [];
        let moved = 0, skipped = 0;
        for (const [i,path] of paths.entries()) {
            progress.textContent = "Moving " + (i+1) + " of " + paths.length;
            if (parent(path) === folder) { skipped++; continue; }
            try {
                await moveFile(path,folder,true);
                moved++;
            } catch (err) {
                failures.push({path,message:err.message});
            }
        }
        selected.clear();
        for (const failure of failures) selected.add(failure.path);
        paint();
        try { await refresh(); }
        catch { notify("Refresh Workflows to see all changes.","warn"); }
        if (failures.length) {
            progress.textContent = moved + " moved, " + skipped + " already there, " + failures.length +
                " failed.\n" + failures.map(f => f.path + " — " + f.message).join("\n");
            return false;
        }
        return true;
    }

    // Keep ComfyUI's native drag payload intact for canvas and other drop targets.
    let dragged, highlighted;
    function highlight(row) {
        if (row === highlighted) return;
        highlighted?.classList.remove("wff-target");
        highlighted = row;
        row?.classList.add("wff-target");
    }
    function resetDrag() { dragged = undefined; highlight(); }
    browse.addEventListener("dragstart", e => {
        resetDrag();
        const info = rowInfo(e.target);
        if (info && !info.folder) dragged = info.path;
    }, capture);
    window.addEventListener("dragend", resetDrag, capture);
    window.addEventListener("pointerdown", resetDrag, capture);
    document.addEventListener("drop", () => setTimeout(resetDrag,0), capture);
    browse.addEventListener("dragleave", e => {
        if (!highlighted?.contains(e.relatedTarget)) highlight();
    }, capture);
    function onDrag(e) {
        if (!dragged) return;
        // Pragmatic Drag and Drop can cover the pointer with a transparent
        // element. Hit-test through that overlay without removing it.
        const target = e.target.closest?.("[data-pdnd-honey-pot]")
            ? document.elementsFromPoint(e.clientX,e.clientY).find(n => !n.closest("[data-pdnd-honey-pot]"))
            : e.target;
        if (!target || !browse.contains(target)) { highlight(); return; }
        let info = rowInfo(target);
        const heading = rootButton.parentElement;
        if (heading?.contains(target)) info = {row:heading,path:"",folder:true};
        if (picker?.contains(target)) info = {row:picker,folder:true,choose:true};
        if (!info?.folder) { highlight(); return; }
        e.preventDefault();
        const valid = parent(dragged) !== info.path;
        if (e.type === "drop") {
            const path = dragged;
            resetDrag();
            if (info.choose) requestAnimationFrame(() => edit("move",path));
            else if (valid) directMove(path,info.path);
        } else {
            if (e.dataTransfer) e.dataTransfer.dropEffect = valid ? "move" : "none";
            highlight(valid ? info.row : null);
        }
    }
    for (const type of ["dragenter","dragover","drop"]) window.addEventListener(type,onDrag,capture);

    // The built-in context menu is portalled to the body after right-click.
    // Only extend the menu opened by this particular Browse row.
    let stopWatching;
    browse.addEventListener("contextmenu", e => {
        stopWatching?.();
        const info = rowInfo(e.target);
        if (!info || info.folder) return;
        if (!selected.has(info.path)) clearSelection();
        const count = selected.size;
        const selector = '[role="menu"][data-reka-menu-content][data-state="open"],.p-contextmenu [role="menubar"],.p-contextmenu [role="menu"]';
        const prior = new Set(document.querySelectorAll(selector));
        const watcher = new MutationObserver(() => {
            const menu = [...document.querySelectorAll(selector)].find(m => !prior.has(m) && m.querySelector('[role="menuitem"]'));
            if (!menu) return;
            stopWatching();
            const sample = menu.querySelector('[role="menuitem"]');
            function entry(label,action) {
                const item = el(sample.localName,"",sample.className + " wff-item");
                item.setAttribute("role","menuitem");
                item.setAttribute("aria-label",label);
                item.tabIndex = 0;
                item.append(el("i","","icon-[lucide--folder-input]"),el("span",label));
                item.onclick = event => {
                    event.stopPropagation();
                    event.preventDefault();
                    menu.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",code:"Escape",bubbles:true,cancelable:true}));
                    requestAnimationFrame(action);
                };
                item.onkeydown = event => {
                    if (["Enter"," "].includes(event.key)) {
                        event.preventDefault();
                        event.stopPropagation();
                        item.click();
                    }
                };
                menu.append(item);
            }
            entry(count > 1 ? "Move to folder… (" + count + ")" : "Move to folder…",() => edit("move",info.path));
            if (count < 2 && parent(info.path)) entry("Move to root",() => directMove(info.path,""));
        });
        const timer = setTimeout(() => watcher.disconnect(),600);
        stopWatching = () => { watcher.disconnect(); clearTimeout(timer); };
        watcher.observe(document.body,{childList:true,subtree:true});
    },capture);

    function edit(op, path) {
        const moving = op === "move";
        const paths = moving && selected.has(path) ? [...selected] : [path];
        const bulk = paths.length > 1;
        const title = bulk ? "Move " + paths.length + " workflows" : {create:"New folder", rename:"Rename folder", move:"Move workflow"}[op];
        const dialog = el("dialog", "", "wff-dialog");
        const input = el(moving ? "select" : "input");
        input.setAttribute("aria-label", moving ? "Destination" : "Folder name");
        const error = el("div");
        error.setAttribute("role","alert");
        const cancel = button("Cancel", () => dialog.close());
        const ok = button(moving ? "Move" : "Save", submit);
        const actions = el("div");
        actions.append(cancel,ok);
        dialog.append(el("strong",title), el("small",bulk ? paths.join("\n") : path || "Workflows"), input, error, actions);
        document.body.append(dialog);
        dialog.onclose = () => dialog.remove();
        dialog.oncancel = e => { if (cancel.disabled) e.preventDefault(); };
        dialog.onkeydown = e => {
            e.stopPropagation();
            if (e.key === "Enter" && e.target === input && !moving) ok.click();
        };
        if (moving) {
            ok.disabled = true;
            refresh().then(() => {
                for (const dir of ["", ...folders])
                    if (paths.some(p => dir !== parent(p))) input.add(new Option(dir || "Workflows (root)", dir));
                if (input.length) ok.disabled = false;
                else error.textContent = "Create a folder in Browse first.";
            }).catch(e => error.textContent = e.message);
        } else {
            input.placeholder = "Folder name";
            if (op === "rename") input.value = base(path);
        }
        dialog.showModal();
        input.focus();
        if (!moving) input.select();

        async function submit() {
            const store = app.extensionManager?.workflow;
            const value = input.value;
            const target = [parent(path),value].filter(Boolean).join("/");
            const affected = w => {
                const key = w.path.replace(/^workflows\//, "");
                return inside(key,path) || inside(key,target);
            };
            let saved = false;
            try {
                if (moving) {
                    ok.disabled = cancel.disabled = input.disabled = true;
                    if (bulk) {
                        if (!await batchMove(paths,value,error)) {
                            cancel.disabled = false;
                            cancel.textContent = "Close";
                            ok.hidden = true;
                            return;
                        }
                    } else await moveFile(path,value);
                    dialog.close();
                    return;
                }
                if (op === "rename") {
                    if (movingFile || store?.isBusy) throw Error("Wait for the current file operation to finish.");
                    if (!Array.isArray(store?.openWorkflows))
                        throw Error("Unable to check open workflows on this frontend.");
                    if (store.openWorkflows.some(affected))
                        throw Error("Save and close affected workflow tabs first.");
                    if (store.bookmarkedWorkflows?.some(affected) &&
                        !confirm("You may need to bookmark affected workflows again. Continue?")) return;
                }
                ok.disabled = cancel.disabled = input.disabled = true;
                const result = await request({op,path,name:value});
                saved = true;
                if (op === "rename") clearSelection();
                for (let d = parent(result.path); d; d = parent(d)) expanded.add(d);
                if (op !== "create") await store.syncWorkflows();
                await refresh();
                if (op === "create" && path) {
                    const node = [...browse.querySelectorAll(".wff-tools")].find(n => n.dataset.path === path);
                    const row = node?.closest('[role="treeitem"][aria-expanded="false"]');
                    row?.querySelector("button[aria-hidden=true]")?.click();
                }
                dialog.close();
            } catch (err) {
                error.textContent = saved ? "Saved. Refresh Workflows to see the change." : err.message;
                cancel.disabled = false;
                ok.disabled = input.disabled = saved;
            }
        }
    }

    function tools(path, folder) {
        const group = el("span","","wff-tools");
        group.dataset.path = path;
        group.dataset.folder = String(folder);
        if (folder) group.append(
            control("New subfolder", "folder-plus", () => edit("create",path)),
            control("Rename folder", "pencil", () => edit("rename",path)));
        else group.append(control("Move workflow", "folder-input", () => edit("move",path)));
        return group;
    }

    // Only supply directories that ComfyUI omits because they contain no JSON.
    function insertEmpty(dir, anchor, level, nativePaths) {
        for (const path of empty.get(dir) || []) {
            if (nativePaths.has(path)) continue;
            const row = el("div","","wff-empty");
            row.style.paddingLeft = (8 + 24 * level) + "px";
            const open = expanded.has(path);
            const label = button("", () => {
                if (open) expanded.delete(path); else expanded.add(path);
                decorate();
            }, path);
            label.setAttribute("aria-expanded",String(open));
            label.append(el("span",open ? "▾" : "▸"), el("i","","icon-[lucide--folder]"), el("span",base(path)));
            row.append(label,tools(path,true));
            anchor.after(row);
            anchor = open ? insertEmpty(path,row,level+1,nativePaths) : row;
        }
        return anchor;
    }

    const observer = new MutationObserver(decorate);
    function decorate() {
        observer.disconnect();
        try {
            const heading = browse.firstElementChild;
            if (!heading) return;
            // Search replaces Browse with a bare TreeExplorer, without a heading.
            if (!searching && !heading.contains(rootButton)) heading.append(rootButton);
            const persisted = searching && app.extensionManager?.workflow?.persistedWorkflows;
            const saved = Array.isArray(persisted) ? new Set(persisted.map(w => w.path)) : null;
            browse.querySelectorAll(".wff-empty").forEach(row => row.remove());
            const nativePaths = new Set();
            const parents = [];
            for (const node of browse.querySelectorAll('[data-testid^="tree-node-root/"]')) {
                const row = node.closest('[role="treeitem"]');
                if (!row) continue;
                const path = node.dataset.testid.slice("tree-node-root/".length);
                const folder = row.dataset.treeNodeType === "folder" || row.hasAttribute("aria-expanded");
                if (!folder && (!/\.json$/i.test(path) || (saved && !saved.has("workflows/" + path)))) {
                    node.querySelector(".wff-tools")?.remove();
                    continue;
                }
                const host = node.querySelector(".node-actions") || node;
                const old = host.querySelector(".wff-tools");
                if (old?.dataset.path !== path) {
                    old?.remove();
                    host.prepend(tools(path,folder));
                }
                nativePaths.add(path);
                if (folder && row.getAttribute("aria-expanded") === "true")
                    parents.push([path,row,Number(row.getAttribute("aria-level")) || 1]);
            }
            if (selected.size) paint();
            if (searching) {
                if (!nativePaths.size) picker.remove();
                else if (!browse.contains(picker)) browse.prepend(picker);
                return;
            }
            for (const args of parents) insertEmpty(...args,nativePaths);
            insertEmpty("",heading,0,nativePaths);
        } finally {
            observer.observe(browse,{subtree:true,childList:true,attributes:true,
                attributeFilter:["aria-expanded","data-testid"]});
        }
    }
    decorate();
    if (!searching) refresh().catch(console.warn);
    const refreshButton = browse.closest(".workflows-sidebar-tab")?.querySelector('[data-testid="workflows-refresh-button"]');
    const reload = () => refresh().catch(console.warn);
    refreshButton?.addEventListener("click", reload);
    return () => {
        events.abort();
        stopWatching?.();
        ++version;
        observer.disconnect();
        refreshButton?.removeEventListener("click", reload);
    };
}

app.registerExtension({
    name:"local.WorkflowFolders",
    setup() {
        document.head.append(el("style",`
[data-wff-selected]{background:#458aff38!important;box-shadow:inset 3px 0 #619dfb;border-radius:4px}
[data-wff-selected] .node-label{font-weight:600}
.wff-dialog small,.wff-dialog [role=alert]{white-space:pre-line;max-height:24vh;overflow:auto;overflow-wrap:anywhere}
.wff-picker{margin:4px 8px 6px;padding:6px;border:1px dashed #8887;border-radius:5px;font-size:12px;text-align:center}
.wff-target{outline:2px solid #619dfb!important;outline-offset:-2px;background:#619dfb30!important;border-radius:5px}
.wff-item:hover,.wff-item:focus{background:var(--accent,#8884)}
.wff-item{display:flex;align-items:center;gap:8px;padding:6px 12px;cursor:pointer}
.wff-item i{width:16px;height:16px}
.wff-tools,.wff-control,.wff-empty,.wff-empty>button{display:inline-flex;align-items:center;gap:4px}
.wff-control,.wff-empty>button,.wff-dialog button{cursor:pointer;color:inherit;border-radius:5px;background:transparent;padding:3px}
.wff-control{font-size:12px;white-space:nowrap;margin-left:4px}
.wff-control i,.wff-empty i{width:16px;height:16px;flex:none}
.wff-control:hover,.wff-empty:hover,.wff-dialog button:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
.wff-empty{display:flex;padding:6px 8px;font-size:14px;margin:0 8px;border-radius:5px}
.wff-empty>button{flex:1;min-width:0;gap:12px}
.wff-empty>button span:first-child{width:20px;flex:none}
.wff-empty>button span:last-child{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.wff-dialog{margin:auto;padding:20px;border:1px solid #8886;border-radius:12px;width:min(360px,92vw);background:var(--comfy-menu-bg,#242424);color:var(--fg-color,#eee);font:14px system-ui;box-shadow:0 10px 45px #0005}
.wff-dialog::backdrop{background:#0006}
.wff-dialog small{display:block;overflow-wrap:anywhere;margin:6px 0 14px;opacity:.8}
.wff-dialog :is(input,select){width:100%;background:var(--comfy-input-bg,#333);color:var(--input-text,#eee);padding:9px;border-radius:6px}
.wff-dialog [role=alert]:not(:empty){margin-top:8px}
.wff-dialog>div:last-child{display:flex;justify-content:flex-end;gap:6px;margin-top:16px}
.wff-dialog button{padding:6px 12px}
.wff-dialog button:last-child{background:#3566bc;color:white}
.wff-dialog button:disabled{opacity:.55}
`));
        const selector = ".comfyui-workflows-browse, .comfyui-workflows-search-panel";
        let current = document.querySelector(selector);
        let detach = current && mount(current);
        new MutationObserver(records => {
            if (current?.isConnected) return;
            detach?.();
            detach = null;
            for (const record of records) for (const node of record.addedNodes) {
                if (node.nodeType !== 1 || !node.isConnected) continue;
                current = node.matches(selector) ? node : node.querySelector(selector);
                if (current) {
                    detach = mount(current);
                    return;
                }
            }
        }).observe(document.body,{subtree:true,childList:true});
    }
});
