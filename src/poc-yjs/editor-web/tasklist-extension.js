import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Fragment } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';

const taskListReorderPluginKey = new PluginKey('veyraTaskListReorder');
const taskItemGetPosMap = new WeakMap();
const taskListGetPosMap = new WeakMap();

const SVG_CHEVRON_RIGHT =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const SVG_LIST_CHECKS =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>';

const SVG_X =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

const SVG_PLUS =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';

const SVG_CHECK =
    '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

const SVG_GRIP =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="3.5" r="1.3"/><circle cx="10.5" cy="3.5" r="1.3"/><circle cx="5.5" cy="8" r="1.3"/><circle cx="10.5" cy="8" r="1.3"/><circle cx="5.5" cy="12.5" r="1.3"/><circle cx="10.5" cy="12.5" r="1.3"/></svg>';

const SVG_CHEVRON_DOWN_SM =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';

const SVG_TRASH =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';

/**
 * NodeView vanilla JS para CustomTaskList.
 * Replica la estructura, atributos y animaciones de TaskListNodeView de Veyra WEB.
 */
class TaskListNodeView {
    constructor(node, view, getPos, editor) {
        this.node = node;
        this.view = view;
        this.getPos = getPos;
        this.editor = editor;
        this.isEditingTitle = false;

        this.initDOM();
        this.syncUI();
    }

    initDOM() {
        this.dom = document.createElement('div');
        this.dom.className = 'veyra-task-list-wrapper';
        this.dom.setAttribute('data-type', 'taskList-wrapper');
        if (typeof this.getPos === 'function') {
            taskListGetPosMap.set(this.dom, this.getPos);
        }

        // ── Header (solo para listas de nivel superior) ──
        this.header = document.createElement('div');
        this.header.className = 'veyra-task-list-header is-visible';
        this.header.setAttribute('contenteditable', 'false');

        const stopHeaderEvent = (e) => {
            if (e.target && e.target.tagName !== 'INPUT') {
                e.stopPropagation();
            }
        };
        this.header.addEventListener('mousedown', stopHeaderEvent);
        this.header.addEventListener('pointerdown', stopHeaderEvent);

        this.titleRow = document.createElement('div');
        this.titleRow.className = 'veyra-task-list-title-row';

        this.collapseBtn = document.createElement('button');
        this.collapseBtn.type = 'button';
        this.collapseBtn.className = 'veyra-task-list-collapse-btn';
        this.collapseBtn.innerHTML = SVG_CHEVRON_RIGHT;
        this.collapseBtn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        this.collapseBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.updateAttrs({ collapsed: !Boolean(this.node.attrs.collapsed) });
        });

        this.iconEl = document.createElement('span');
        this.iconEl.className = 'veyra-task-list-icon';
        this.iconEl.innerHTML = SVG_LIST_CHECKS;

        this.titleInput = document.createElement('input');
        this.titleInput.type = 'text';
        this.titleInput.className = 'veyra-task-list-title-input';
        this.titleInput.placeholder = 'Lista sin título';
        this.titleInput.setAttribute('aria-label', 'Título de la lista de tareas');
        this.titleInput.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.titleInput.addEventListener('mousedown', (e) => e.stopPropagation());
        this.titleInput.addEventListener('focus', () => {
            this.isEditingTitle = true;
        });
        this.titleInput.addEventListener('input', (e) => {
            const val = e.target.value;
            this.updateAttrs({ title: val });
        });
        this.titleInput.addEventListener('blur', () => {
            this.isEditingTitle = false;
            const trimmed = this.titleInput.value.trim();
            if (trimmed !== this.titleInput.value) {
                this.titleInput.value = trimmed;
                this.updateAttrs({ title: trimmed });
            }
        });
        this.titleInput.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                this.titleInput.blur();
                if (typeof this.getPos === 'function') {
                    const pos = this.getPos();
                    if (typeof pos === 'number') {
                        this.editor.commands.focus(pos + 2);
                    }
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.titleInput.blur();
                this.editor.commands.focus();
            }
        });

        this.counterEl = document.createElement('span');
        this.counterEl.className = 'veyra-task-list-counter';

        this.clearTitleBtn = document.createElement('button');
        this.clearTitleBtn.type = 'button';
        this.clearTitleBtn.className = 'veyra-task-list-clear-btn';
        this.clearTitleBtn.title = 'Quitar título';
        this.clearTitleBtn.setAttribute('aria-label', 'Quitar título');
        this.clearTitleBtn.innerHTML = SVG_X;
        this.clearTitleBtn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.titleInput.value = '';
            this.updateAttrs({ title: '' });
            this.isEditingTitle = false;
        });

        this.titleRow.appendChild(this.collapseBtn);
        this.titleRow.appendChild(this.iconEl);
        this.titleRow.appendChild(this.titleInput);
        this.titleRow.appendChild(this.counterEl);
        this.titleRow.appendChild(this.clearTitleBtn);
        this.header.appendChild(this.titleRow);

        // ── Cuerpo colapsable (contiene el ul[data-type="taskList"] de ProseMirror) ──
        this.bodyCollapse = document.createElement('div');
        this.bodyCollapse.className = 'veyra-task-list-body-collapse';

        this.bodyCollapseInner = document.createElement('div');
        this.bodyCollapseInner.className = 'veyra-task-list-body-collapse-inner';

        this.contentDOM = document.createElement('ul');
        this.contentDOM.setAttribute('data-type', 'taskList');

        this.bodyCollapseInner.appendChild(this.contentDOM);
        this.bodyCollapse.appendChild(this.bodyCollapseInner);

        // ── Botón "+ Añadir tarea pendiente" cuando todas están completadas ──
        this.emptyPendingEl = document.createElement('div');
        this.emptyPendingEl.className = 'veyra-task-list-empty-pending';
        this.emptyPendingEl.setAttribute('contenteditable', 'false');

        this.addPendingBtn = document.createElement('button');
        this.addPendingBtn.type = 'button';
        this.addPendingBtn.className = 'veyra-task-list-add-pending-btn';
        this.addPendingBtn.innerHTML = `${SVG_PLUS}<span>Añadir tarea pendiente</span>`;
        this.addPendingBtn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.handleAddPendingTask();
        });
        this.emptyPendingEl.appendChild(this.addPendingBtn);

        // ── Sección colapsable de tareas completadas ──
        this.completedSection = document.createElement('div');
        this.completedSection.className = 'veyra-task-list-completed-section';
        this.completedSection.setAttribute('contenteditable', 'false');
        this.completedSection.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.completedSection.addEventListener('mousedown', (e) => e.stopPropagation());

        this.completedToggle = document.createElement('button');
        this.completedToggle.type = 'button';
        this.completedToggle.className = 'veyra-task-list-completed-toggle';
        this.completedToggle.innerHTML = `
            <span class="veyra-task-list-completed-chevron">${SVG_CHEVRON_RIGHT}</span>
            <span>Completadas</span>
            <span class="veyra-task-list-completed-count">0</span>
        `;
        this.completedChevronEl = this.completedToggle.querySelector('.veyra-task-list-completed-chevron');
        this.completedCountEl = this.completedToggle.querySelector('.veyra-task-list-completed-count');

        this.completedToggle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        this.completedToggle.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isCompletedCollapsed = this.node.attrs.completedCollapsed !== false;
            this.updateAttrs({ completedCollapsed: !isCompletedCollapsed });
        });

        this.completedCollapse = document.createElement('div');
        this.completedCollapse.className = 'veyra-task-list-completed-collapse';

        this.completedCollapseInner = document.createElement('div');
        this.completedCollapseInner.className = 'veyra-task-list-completed-collapse-inner';

        this.completedListEl = document.createElement('div');
        this.completedListEl.className = 'veyra-task-list-completed-list';

        this.completedCollapseInner.appendChild(this.completedListEl);
        this.completedCollapse.appendChild(this.completedCollapseInner);

        this.completedSection.appendChild(this.completedToggle);
        this.completedSection.appendChild(this.completedCollapse);

        this.dom.appendChild(this.header);
        this.dom.appendChild(this.bodyCollapse);
        this.dom.appendChild(this.emptyPendingEl);
        this.dom.appendChild(this.completedSection);
    }

    updateAttrs(patch) {
        if (typeof this.getPos !== 'function') return;
        const pos = this.getPos();
        if (typeof pos !== 'number') return;
        const currentNode = this.editor.state.doc.nodeAt(pos);
        if (!currentNode || currentNode.type.name !== 'taskList') return;
        const tr = this.editor.state.tr.setNodeMarkup(pos, undefined, {
            ...currentNode.attrs,
            ...patch,
        });
        this.editor.view.dispatch(tr);
    }

    handleAddPendingTask() {
        if (!this.editor.isEditable || typeof this.getPos !== 'function') return;
        const listPos = this.getPos();
        if (typeof listPos !== 'number') return;
        const taskItemType = this.editor.state.schema.nodes.taskItem;
        const paragraphType = this.editor.state.schema.nodes.paragraph;
        if (!taskItemType || !paragraphType) return;

        const newItem = taskItemType.create({ checked: false }, paragraphType.create());
        const tr = this.editor.state.tr.insert(listPos + 1, newItem);
        try {
            tr.setSelection(TextSelection.near(tr.doc.resolve(listPos + 3)));
        } catch {
            // Ignorar si no se puede resolver la selección
        }
        this.editor.view.dispatch(tr);
        this.editor.view.focus();
    }

    handleUncheckTask(itemPos) {
        if (!this.editor.isEditable) return;
        const currentNode = this.editor.state.doc.nodeAt(itemPos);
        if (!currentNode || currentNode.type.name !== 'taskItem') return;
        const tr = this.editor.state.tr.setNodeMarkup(itemPos, undefined, {
            ...currentNode.attrs,
            checked: false,
        });
        this.editor.view.dispatch(tr);
    }

    handleDeleteCompletedTask(itemPos) {
        if (!this.editor.isEditable) return;
        const currentNode = this.editor.state.doc.nodeAt(itemPos);
        if (!currentNode || currentNode.type.name !== 'taskItem') return;
        const listPos = typeof this.getPos === 'function' ? this.getPos() : null;

        const tr = this.editor.state.tr;
        if (this.node.childCount <= 1 && typeof listPos === 'number') {
            const paragraphType = this.editor.state.schema.nodes.paragraph;
            if (paragraphType) {
                tr.replaceWith(listPos, listPos + this.node.nodeSize, paragraphType.create());
            } else {
                tr.delete(listPos, listPos + this.node.nodeSize);
            }
        } else {
            tr.delete(itemPos, itemPos + currentNode.nodeSize);
        }
        this.editor.view.dispatch(tr);
    }

    syncUI() {
        const savedTitle = (this.node.attrs.title) || '';
        const isCompletedCollapsed = this.node.attrs.completedCollapsed !== false;
        const isEditable = this.editor ? this.editor.isEditable : true;

        let isNested = false;
        let listPos = null;
        if (typeof this.getPos === 'function') {
            const pos = this.getPos();
            if (typeof pos === 'number') {
                listPos = pos;
                try {
                    const resolved = this.editor.state.doc.resolve(pos);
                    isNested = resolved.parent.type.name === 'taskItem';
                } catch {
                    isNested = false;
                }
            }
        }

        let totalTasks = 0;
        let checkedTasks = 0;
        const completedItems = [];

        this.node.forEach((child, offset) => {
            if (child.type.name === 'taskItem') {
                totalTasks++;
                if (child.attrs.checked) {
                    checkedTasks++;
                    if (!isNested && listPos !== null) {
                        completedItems.push({
                            pos: listPos + 1 + offset,
                            text: child.textBetween(0, child.content.size, ' ').trim(),
                        });
                    }
                }
            }
        });

        const pendingTasks = totalTasks - checkedTasks;
        const hasTitle = Boolean(savedTitle.trim());
        const showCompletedSection = !isNested && checkedTasks > 0;
        const allCompleted = !isNested && pendingTasks === 0 && checkedTasks > 0;
        const isListCollapsed = !isNested && Boolean(this.node.attrs.collapsed);

        this.dom.classList.toggle('is-nested', isNested);
        this.dom.classList.toggle('has-title', hasTitle);
        this.dom.classList.toggle('has-completed-tasks', showCompletedSection);
        this.dom.classList.toggle('all-tasks-completed', allCompleted);
        this.dom.classList.toggle('is-list-collapsed', isListCollapsed);

        if (savedTitle) {
            this.contentDOM.setAttribute('data-title', savedTitle);
        } else {
            this.contentDOM.removeAttribute('data-title');
        }

        // Header
        this.header.style.display = isNested ? 'none' : '';
        if (!isNested) {
            this.collapseBtn.setAttribute('aria-expanded', isListCollapsed ? 'false' : 'true');
            this.collapseBtn.title = isListCollapsed ? 'Desplegar lista de tareas' : 'Contraer lista de tareas';
            this.collapseBtn.classList.toggle('is-open', !isListCollapsed);

            if (!this.isEditingTitle && this.titleInput.value !== savedTitle) {
                this.titleInput.value = savedTitle;
            }
            this.titleInput.disabled = !isEditable;

            if (totalTasks > 0) {
                this.counterEl.style.display = '';
                this.counterEl.textContent = `${checkedTasks}/${totalTasks}`;
                this.counterEl.classList.toggle('is-complete', checkedTasks === totalTasks);
            } else {
                this.counterEl.style.display = 'none';
            }

            this.clearTitleBtn.style.display = hasTitle && isEditable ? 'inline-flex' : 'none';
        }

        // Empty pending button
        this.emptyPendingEl.style.display = allCompleted && isEditable ? '' : 'none';

        // Completed section
        this.completedSection.style.display = showCompletedSection ? '' : 'none';
        if (showCompletedSection) {
            this.completedSection.classList.toggle('is-collapsed', isCompletedCollapsed);
            this.completedToggle.setAttribute('aria-expanded', isCompletedCollapsed ? 'false' : 'true');
            this.completedChevronEl.classList.toggle('is-open', !isCompletedCollapsed);
            this.completedCountEl.textContent = String(checkedTasks);
            this.completedCollapse.classList.toggle('is-open', !isCompletedCollapsed);
            this.completedCollapse.setAttribute('aria-hidden', isCompletedCollapsed ? 'true' : 'false');

            this.completedListEl.innerHTML = '';
            completedItems.forEach((item) => {
                const row = document.createElement('div');
                row.className = 'veyra-task-list-completed-item';

                const checkboxBtn = document.createElement('button');
                checkboxBtn.type = 'button';
                checkboxBtn.className = 'veyra-task-list-completed-checkbox';
                checkboxBtn.disabled = !isEditable;
                checkboxBtn.title = 'Marcar como pendiente';
                checkboxBtn.setAttribute('aria-label', `Marcar como pendiente: ${item.text || 'Tarea'}`);
                checkboxBtn.innerHTML = SVG_CHECK;
                checkboxBtn.addEventListener('pointerdown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.handleUncheckTask(item.pos);
                });

                const body = document.createElement('div');
                body.className = 'veyra-task-list-completed-body';

                const textEl = document.createElement('span');
                textEl.className = `veyra-task-list-completed-text${!item.text ? ' is-empty' : ''}`;
                textEl.textContent = item.text || 'Tarea sin texto';
                body.appendChild(textEl);

                row.appendChild(checkboxBtn);
                row.appendChild(body);

                if (isEditable) {
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.className = 'veyra-task-list-completed-delete';
                    delBtn.title = 'Eliminar tarea';
                    delBtn.setAttribute('aria-label', `Eliminar tarea: ${item.text || 'Tarea'}`);
                    delBtn.innerHTML = SVG_X;
                    delBtn.addEventListener('pointerdown', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        this.handleDeleteCompletedTask(item.pos);
                    });
                    row.appendChild(delBtn);
                }

                this.completedListEl.appendChild(row);
            });
        }
    }

    update(updatedNode) {
        if (updatedNode.type.name !== 'taskList') return false;
        this.node = updatedNode;
        this.syncUI();
        return true;
    }

    stopEvent(event) {
        const target = event.target;
        if (!target) return false;
        if (
            this.header.contains(target) ||
            this.emptyPendingEl.contains(target) ||
            this.completedSection.contains(target)
        ) {
            return true;
        }
        return false;
    }

    ignoreMutation(mutation) {
        if (!this.contentDOM.contains(mutation.target)) {
            return true;
        }
        if (mutation.target === this.contentDOM && mutation.type === 'attributes') {
            return true;
        }
        return false;
    }
}

export const CustomTaskList = TaskList.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            title: {
                default: '',
                parseHTML: (element) => element.getAttribute('data-title') || '',
                renderHTML: (attributes) => {
                    if (!attributes.title) return {};
                    return { 'data-title': attributes.title };
                },
            },
            completedCollapsed: {
                default: true,
                parseHTML: (element) => element.getAttribute('data-completed-collapsed') !== 'false',
                renderHTML: (attributes) => {
                    if (attributes.completedCollapsed === false) {
                        return { 'data-completed-collapsed': 'false' };
                    }
                    return {};
                },
            },
            collapsed: {
                default: false,
                parseHTML: (element) => element.getAttribute('data-list-collapsed') === 'true',
                renderHTML: (attributes) =>
                    attributes.collapsed ? { 'data-list-collapsed': 'true' } : {},
            },
        };
    },

    addProseMirrorPlugins() {
        const parentPlugins = this.parent?.() ?? [];

        const reorderPlugin = new Plugin({
            key: taskListReorderPluginKey,
            appendTransaction(transactions, _oldState, newState) {
                const docChanged = transactions.some((t) => t.docChanged);
                if (!docChanged) return null;

                const shouldSkip = transactions.some(
                    (t) =>
                        Boolean(t.getMeta('y-sync$')) ||
                        Boolean(t.getMeta('history$')) ||
                        Boolean(t.getMeta('veyra-task-reorder'))
                );
                if (shouldSkip) return null;

                const listsToReorder = [];

                newState.doc.descendants((node, pos, parent) => {
                    if (node.type.name !== 'taskList') return true;
                    if (parent && parent.type.name === 'taskItem') return false;

                    let seenChecked = false;
                    let needsReorder = false;

                    node.forEach((child) => {
                        if (child.type.name !== 'taskItem') return;
                        if (child.attrs.checked) {
                            seenChecked = true;
                        } else if (seenChecked) {
                            needsReorder = true;
                        }
                    });

                    if (needsReorder) {
                        listsToReorder.push({ pos, node });
                    }

                    return false;
                });

                if (listsToReorder.length === 0) return null;

                const tr = newState.tr;
                tr.setMeta('veyra-task-reorder', true);

                for (let i = listsToReorder.length - 1; i >= 0; i--) {
                    const { pos, node } = listsToReorder[i];
                    const pending = [];
                    const completed = [];

                    node.forEach((child) => {
                        if (child.type.name === 'taskItem' && child.attrs.checked) {
                            completed.push(child);
                        } else {
                            pending.push(child);
                        }
                    });

                    const newContent = Fragment.fromArray([...pending, ...completed]);
                    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, newContent);
                }

                try {
                    const { $from } = tr.selection;
                    for (let d = $from.depth; d > 0; d--) {
                        const ancestor = $from.node(d);
                        if (ancestor.type.name === 'taskItem' && ancestor.attrs.checked) {
                            const parentList = d > 1 ? $from.node(d - 1) : null;
                            const grandParent = d > 2 ? $from.node(d - 2) : null;
                            if (
                                parentList?.type.name === 'taskList' &&
                                (!grandParent || grandParent.type.name !== 'taskItem')
                            ) {
                                const listPos = $from.before(d - 1);
                                let firstPendingPos = null;
                                let offset = 0;
                                parentList.forEach((child) => {
                                    if (
                                        firstPendingPos === null &&
                                        child.type.name === 'taskItem' &&
                                        !child.attrs.checked
                                    ) {
                                        firstPendingPos = listPos + 1 + offset + 2;
                                    }
                                    offset += child.nodeSize;
                                });

                                if (firstPendingPos !== null) {
                                    tr.setSelection(TextSelection.near(tr.doc.resolve(firstPendingPos)));
                                } else {
                                    const afterListPos = Math.min(
                                        tr.doc.content.size,
                                        listPos + parentList.nodeSize
                                    );
                                    tr.setSelection(TextSelection.near(tr.doc.resolve(afterListPos)));
                                }
                            }
                            break;
                        }
                    }
                } catch {
                    // Ignorar si no se puede ajustar la selección
                }

                return tr;
            },
            props: {
                handleKeyDown(view, event) {
                    if (
                        event.key !== 'ArrowDown' ||
                        event.shiftKey ||
                        event.altKey ||
                        event.ctrlKey ||
                        event.metaKey
                    ) {
                        return false;
                    }

                    const { state } = view;
                    const { $from, empty } = state.selection;
                    if (!empty || !view.endOfTextblock('down')) return false;

                    for (let d = $from.depth; d > 0; d--) {
                        const node = $from.node(d);
                        if (node.type.name === 'taskItem' && !node.attrs.checked) {
                            const parentList = d > 1 ? $from.node(d - 1) : null;
                            const grandParent = d > 2 ? $from.node(d - 2) : null;
                            if (
                                parentList?.type.name === 'taskList' &&
                                (!grandParent || grandParent.type.name !== 'taskItem')
                            ) {
                                const indexInList = $from.index(d - 1);
                                const nextChild =
                                    indexInList + 1 < parentList.childCount
                                        ? parentList.child(indexInList + 1)
                                        : null;

                                if (nextChild && nextChild.type.name === 'taskItem' && nextChild.attrs.checked) {
                                    const afterListPos = $from.after(d - 1);
                                    if (afterListPos < state.doc.content.size) {
                                        const tr = state.tr.setSelection(
                                            TextSelection.near(state.doc.resolve(afterListPos))
                                        );
                                        view.dispatch(tr.scrollIntoView());
                                    }
                                    return true;
                                }
                            }
                            break;
                        }
                    }

                    return false;
                },
            },
        });

        return [...parentPlugins, reorderPlugin];
    },

    addNodeView() {
        return ({ node, view, getPos, editor }) => {
            return new TaskListNodeView(node, view, getPos, editor);
        };
    },
});

// ── Drag & Drop helpers para CustomTaskItem ──
function createDragGhost(sourceLi, clientX, clientY) {
    const rect = sourceLi.getBoundingClientRect();
    const ghost = sourceLi.cloneNode(true);
    ghost.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
    ghost.classList.add('veyra-task-drag-ghost');

    const isLightSheet =
        Boolean(sourceLi.closest('.sheet-light-mode')) ||
        document.documentElement.classList.contains('light');
    if (isLightSheet) {
        ghost.classList.add('is-light');
    }

    ghost.style.position = 'fixed';
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.pointerEvents = 'none';
    ghost.style.zIndex = '9999';
    ghost.style.margin = '0';
    ghost.dataset.offsetX = String(clientX - rect.left);
    ghost.dataset.offsetY = String(clientY - rect.top);
    document.body.appendChild(ghost);
    return ghost;
}

function resolveBestTargetLi(clientX, clientY, editor, sourcePos, sourceEnd) {
    const isValidTarget = (li) => {
        if (!editor.view.dom.contains(li)) return null;
        const targetPos = taskItemGetPosMap.get(li)?.();
        if (typeof targetPos !== 'number') return null;
        if (targetPos >= sourcePos && targetPos < sourceEnd) return null;
        return targetPos;
    };

    const elUnder = document.elementFromPoint(clientX, clientY);
    let directLi = elUnder?.closest ? elUnder.closest('li') : null;
    while (directLi && !taskItemGetPosMap.has(directLi)) {
        directLi = directLi.parentElement?.closest ? directLi.parentElement.closest('li') : null;
    }
    if (directLi) {
        const targetPos = isValidTarget(directLi);
        if (targetPos !== null) {
            const rect = directLi.getBoundingClientRect();
            const position = clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            return { element: directLi, targetPos, position };
        }
    }

    const targetWrapper = elUnder?.closest
        ? elUnder.closest('.veyra-task-list-wrapper:not(.is-nested)')
        : null;
    if (!targetWrapper || !editor.view.dom.contains(targetWrapper)) return null;

    const wrapperRect = targetWrapper.getBoundingClientRect();
    if (clientY < wrapperRect.top - 24 || clientY > wrapperRect.bottom + 24) {
        return null;
    }

    const allLis = Array.from(targetWrapper.querySelectorAll('li')).filter((li) => {
        if (!taskItemGetPosMap.has(li)) return false;
        const style = window.getComputedStyle(li);
        return style.display !== 'none';
    });

    let best = null;
    for (const li of allLis) {
        const targetPos = isValidTarget(li);
        if (targetPos === null) continue;

        const rect = li.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const distance = Math.abs(clientY - midY);
        const position = clientY < midY ? 'before' : 'after';

        if (!best || distance < best.distance) {
            best = { element: li, targetPos, distance, position };
        }
    }

    if (best) {
        return { element: best.element, targetPos: best.targetPos, position: best.position };
    }

    // Si la lista destino no tiene tareas pendientes visibles (ej. todas completadas o colapsada),
    // permitir soltar directamente dentro de esa lista.
    const targetListPos = taskListGetPosMap.get(targetWrapper)?.();
    if (typeof targetListPos === 'number') {
        const targetListNode = editor.state.doc.nodeAt(targetListPos);
        if (targetListNode && targetListNode.type.name === 'taskList') {
            const targetListEnd = targetListPos + targetListNode.nodeSize;
            if (sourcePos < targetListPos || sourcePos >= targetListEnd) {
                return {
                    element: targetWrapper,
                    targetPos: targetListPos,
                    position: 'into-list',
                };
            }
        }
    }

    return null;
}

function moveTaskItem(editor, sourcePos, targetPos, position) {
    const { view } = editor;
    const { state } = view;
    const sourceNode = state.doc.nodeAt(sourcePos);
    const targetNode = state.doc.nodeAt(targetPos);

    if (!sourceNode || sourceNode.type.name !== 'taskItem') {
        return;
    }

    let insertPos;
    if (position === 'into-list') {
        if (!targetNode || targetNode.type.name !== 'taskList') return;
        insertPos = targetPos + 1;
    } else {
        if (!targetNode || targetNode.type.name !== 'taskItem') return;
        insertPos = position === 'before' ? targetPos : targetPos + targetNode.nodeSize;
    }

    const sourceEnd = sourcePos + sourceNode.nodeSize;
    if (position !== 'into-list' && targetPos >= sourcePos && targetPos < sourceEnd) return;
    if (insertPos === sourcePos || insertPos === sourceEnd) return;

    let deleteFrom = sourcePos;
    let deleteTo = sourceEnd;
    try {
        const $source = state.doc.resolve(sourcePos);
        const parentList = $source.parent;
        if (parentList && parentList.type.name === 'taskList' && parentList.childCount === 1) {
            deleteFrom = $source.before($source.depth);
            deleteTo = $source.after($source.depth);
        }
    } catch {
        // Mantener deleteFrom/deleteTo del taskItem
    }

    const tr = state.tr;
    let newItemPos;

    if (insertPos > sourcePos) {
        tr.insert(insertPos, sourceNode);
        tr.delete(deleteFrom, deleteTo);
        newItemPos = insertPos - (deleteTo - deleteFrom);
    } else {
        tr.delete(deleteFrom, deleteTo);
        tr.insert(insertPos, sourceNode);
        newItemPos = insertPos;
    }

    try {
        const safePos = Math.min(tr.doc.content.size, newItemPos + 2);
        tr.setSelection(TextSelection.near(tr.doc.resolve(safePos)));
    } catch {
        // Ignorar
    }

    view.dispatch(tr);
    view.focus();
}

export const CustomTaskItem = TaskItem.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            collapsed: {
                default: false,
                keepOnSplit: false,
                parseHTML: (element) => element.getAttribute('data-collapsed') === 'true',
                renderHTML: (attributes) =>
                    attributes.collapsed ? { 'data-collapsed': 'true' } : {},
            },
        };
    },

    addNodeView() {
        const parentNodeView = this.parent?.();

        return (props) => {
            const nodeView = parentNodeView?.(props);
            if (!nodeView || !nodeView.dom) {
                return nodeView;
            }

            const listItem = nodeView.dom;
            const { editor, getPos } = props;

            if (typeof getPos === 'function') {
                taskItemGetPosMap.set(listItem, getPos);
            }

            const dragHandle = document.createElement('span');
            dragHandle.className = 'veyra-task-drag-handle';
            dragHandle.contentEditable = 'false';
            dragHandle.title = 'Arrastrar para reordenar';
            dragHandle.setAttribute('aria-label', 'Arrastrar para reordenar');
            dragHandle.innerHTML = SVG_GRIP;

            const collapseBtn = document.createElement('button');
            collapseBtn.type = 'button';
            collapseBtn.className = 'veyra-task-collapse-btn';
            collapseBtn.contentEditable = 'false';
            collapseBtn.innerHTML = SVG_CHEVRON_DOWN_SM;

            const syncCollapseState = (targetNode) => {
                const hasNested = targetNode.content.content.some(
                    (child) =>
                        child.type.name === 'taskList' ||
                        child.type.name === 'bulletList' ||
                        child.type.name === 'orderedList'
                );
                const isCollapsed = Boolean(targetNode.attrs.collapsed);
                listItem.setAttribute('data-has-children', hasNested ? 'true' : 'false');
                listItem.setAttribute('data-collapsed', isCollapsed ? 'true' : 'false');
                collapseBtn.title = isCollapsed ? 'Desplegar subtareas' : 'Contraer subtareas';
                collapseBtn.setAttribute('aria-label', collapseBtn.title);
                collapseBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
            };

            syncCollapseState(props.node);

            const handleCollapsePointerDown = (e) => {
                e.preventDefault();
                e.stopPropagation();
            };

            const handleCollapseClick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (typeof getPos !== 'function') return;
                const pos = getPos();
                if (typeof pos !== 'number') return;
                const currentNode = editor.state.doc.nodeAt(pos);
                if (!currentNode || currentNode.type.name !== 'taskItem') return;
                editor.view.dispatch(
                    editor.state.tr.setNodeMarkup(pos, undefined, {
                        ...currentNode.attrs,
                        collapsed: !currentNode.attrs.collapsed,
                    })
                );
            };

            collapseBtn.addEventListener('pointerdown', handleCollapsePointerDown);
            collapseBtn.addEventListener('click', handleCollapseClick);

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'veyra-task-delete-btn';
            deleteBtn.contentEditable = 'false';
            deleteBtn.title = 'Eliminar tarea';
            deleteBtn.setAttribute('aria-label', 'Eliminar tarea');
            deleteBtn.innerHTML = SVG_TRASH;

            const handleDeletePointerDown = (e) => {
                e.preventDefault();
                e.stopPropagation();
            };

            const handleDeleteClick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!editor.isEditable || typeof getPos !== 'function') return;
                const pos = getPos();
                if (typeof pos !== 'number') return;
                const currentNode = editor.state.doc.nodeAt(pos);
                if (!currentNode || currentNode.type.name !== 'taskItem') return;
                const $pos = editor.state.doc.resolve(pos);
                const parent = $pos.parent;
                if (parent.type.name === 'taskList' && parent.childCount === 1) {
                    const listPos = $pos.before($pos.depth);
                    editor.view.dispatch(editor.state.tr.delete(listPos, listPos + parent.nodeSize));
                } else {
                    editor.view.dispatch(editor.state.tr.delete(pos, pos + currentNode.nodeSize));
                }
            };

            deleteBtn.addEventListener('pointerdown', handleDeletePointerDown);
            deleteBtn.addEventListener('click', handleDeleteClick);

            const handlePointerDown = (startEvent) => {
                if (!editor.isEditable || typeof getPos !== 'function') return;
                if (startEvent.pointerType === 'mouse' && startEvent.button !== 0) return;

                const sourcePos = getPos();
                if (typeof sourcePos !== 'number') return;

                const sourceNode = editor.state.doc.nodeAt(sourcePos);
                if (!sourceNode || sourceNode.type.name !== 'taskItem') return;

                startEvent.preventDefault();
                startEvent.stopPropagation();

                const pointerId = startEvent.pointerId;
                const startX = startEvent.clientX;
                const startY = startEvent.clientY;
                const sourceEnd = sourcePos + sourceNode.nodeSize;

                let isDragging = false;
                let ghostEl = null;
                let dropLine = null;
                let dropTarget = null;

                const clearIndicator = () => {
                    dropTarget = null;
                    if (dropLine) {
                        dropLine.remove();
                        dropLine = null;
                    }
                };

                const cleanup = () => {
                    window.removeEventListener('pointermove', onPointerMove, true);
                    window.removeEventListener('pointerup', onPointerUp, true);
                    window.removeEventListener('pointercancel', onPointerCancel, true);
                    try {
                        if (dragHandle.hasPointerCapture?.(pointerId)) {
                            dragHandle.releasePointerCapture(pointerId);
                        }
                    } catch {
                        // Ignorar
                    }
                    clearIndicator();
                    listItem.classList.remove('is-dragging');
                    document.body.classList.remove('veyra-task-dragging-active');
                    if (ghostEl) {
                        ghostEl.remove();
                        ghostEl = null;
                    }
                };

                try {
                    dragHandle.setPointerCapture?.(pointerId);
                } catch {
                    // Ignorar si no soporta pointer capture
                }

                const onPointerMove = (moveEvent) => {
                    if (moveEvent.pointerId !== pointerId) return;

                    if (!isDragging) {
                        const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
                        if (dist < 5) return;
                        isDragging = true;
                        listItem.classList.add('is-dragging');
                        document.body.classList.add('veyra-task-dragging-active');
                        ghostEl = createDragGhost(listItem, moveEvent.clientX, moveEvent.clientY);
                    }

                    moveEvent.preventDefault();

                    if (ghostEl) {
                        const offsetX = Number(ghostEl.dataset.offsetX || 0);
                        const offsetY = Number(ghostEl.dataset.offsetY || 0);
                        ghostEl.style.left = `${moveEvent.clientX - offsetX}px`;
                        ghostEl.style.top = `${moveEvent.clientY - offsetY}px`;
                    }

                    const resolved = resolveBestTargetLi(
                        moveEvent.clientX,
                        moveEvent.clientY,
                        editor,
                        sourcePos,
                        sourceEnd
                    );

                    if (!resolved) {
                        clearIndicator();
                        return;
                    }

                    if (
                        dropTarget &&
                        dropTarget.element === resolved.element &&
                        dropTarget.position === resolved.position
                    ) {
                        return;
                    }

                    clearIndicator();
                    const r = resolved.element.getBoundingClientRect();
                    dropLine = document.createElement('div');
                    dropLine.className = 'veyra-task-drop-line';
                    if (resolved.position === 'into-list') {
                        dropLine.style.left = `${r.left + 10}px`;
                        dropLine.style.width = `${Math.max(40, r.width - 20)}px`;
                        dropLine.style.top = `${r.top + 36}px`;
                    } else {
                        dropLine.style.left = `${r.left}px`;
                        dropLine.style.width = `${r.width}px`;
                        dropLine.style.top = `${(resolved.position === 'before' ? r.top : r.bottom) - 1}px`;
                    }
                    document.body.appendChild(dropLine);
                    dropTarget = resolved;
                };

                const onPointerUp = (upEvent) => {
                    if (upEvent.pointerId !== pointerId) return;
                    const finalDrop =
                        dropTarget ??
                        (isDragging
                            ? resolveBestTargetLi(
                                upEvent.clientX,
                                upEvent.clientY,
                                editor,
                                sourcePos,
                                sourceEnd
                            )
                            : null);
                    const didDrag = isDragging;
                    cleanup();

                    if (didDrag && finalDrop) {
                        moveTaskItem(
                            editor,
                            sourcePos,
                            finalDrop.targetPos,
                            finalDrop.position
                        );
                    }
                };

                const onPointerCancel = (cancelEvent) => {
                    if (cancelEvent.pointerId !== pointerId) return;
                    cleanup();
                };

                window.addEventListener('pointermove', onPointerMove, true);
                window.addEventListener('pointerup', onPointerUp, true);
                window.addEventListener('pointercancel', onPointerCancel, true);
            };

            const handleTouchStart = (e) => {
                e.preventDefault();
                e.stopPropagation();
            };

            dragHandle.addEventListener('touchstart', handleTouchStart, { passive: false });
            dragHandle.addEventListener('pointerdown', handlePointerDown);

            listItem.insertBefore(collapseBtn, listItem.firstChild);
            listItem.insertBefore(dragHandle, listItem.firstChild);
            listItem.appendChild(deleteBtn);

            const originalStopEvent = nodeView.stopEvent?.bind(nodeView);
            nodeView.stopEvent = (event) => {
                const target = event?.target;
                if (
                    target &&
                    (dragHandle.contains(target) ||
                        collapseBtn.contains(target) ||
                        deleteBtn.contains(target))
                ) {
                    return true;
                }
                return originalStopEvent ? originalStopEvent(event) : false;
            };

            const originalUpdate = nodeView.update?.bind(nodeView);
            nodeView.update = (updatedNode, decorations, innerDecorations) => {
                const res = originalUpdate ? originalUpdate(updatedNode, decorations, innerDecorations) : true;
                if (res && updatedNode.type.name === 'taskItem') {
                    syncCollapseState(updatedNode);
                }
                return res;
            };

            const originalDestroy = nodeView.destroy?.bind(nodeView);
            nodeView.destroy = () => {
                taskItemGetPosMap.delete(listItem);
                dragHandle.removeEventListener('touchstart', handleTouchStart);
                dragHandle.removeEventListener('pointerdown', handlePointerDown);
                collapseBtn.removeEventListener('pointerdown', handleCollapsePointerDown);
                collapseBtn.removeEventListener('click', handleCollapseClick);
                deleteBtn.removeEventListener('pointerdown', handleDeletePointerDown);
                deleteBtn.removeEventListener('click', handleDeleteClick);
                originalDestroy?.();
            };

            return nodeView;
        };
    },
});
