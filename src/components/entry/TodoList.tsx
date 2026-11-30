import { useRef, useState, useEffect } from 'react';
import type { KeyboardEvent } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { CollisionDetection, DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { addDays, subDays, format, parseISO } from 'date-fns';
import { Check, EllipsisVertical, GripVertical, ListPlus, Maximize2, Ban, Pencil, Plus, Trash2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { TodoActionSheet } from './TodoActionSheet';
import { groupTodos, progress, reorderGroup } from '../../lib/todos';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../ui/context-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { Calendar } from '../ui/calendar';
import type { Todo } from '../../types';

interface SortableTodoItemProps {
  todo: Todo;
  date?: string;
  /** This task's subtasks; always empty for a subtask. */
  subtasks?: Todo[];
  /** True for a subtask of a cancelled parent. */
  parentCancelled?: boolean;
  onAdd: (content: string, parentId?: string) => Promise<void>;
  onToggle: (id: string, completed: boolean) => void;
  onCancel: (id: string, cancelled: boolean) => void;
  onRemove: (id: string) => void;
  onEdit: (id: string, content: string) => void;
  onMove?: (id: string, targetDate: string) => void;
  onRequestCustomMove?: (id: string, entryDate: string) => void;
}

function SortableTodoItem({ todo, date, subtasks = [], parentCancelled = false, onAdd, onToggle, onCancel, onRemove, onEdit, onMove, onRequestCustomMove }: SortableTodoItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: todo.id });
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(todo.content);
  const [sheetOpen, setSheetOpen] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const [addingSubtask, setAddingSubtask] = useState(false);

  const isSubtask = todo.parentId !== null;
  const cancelled = todo.cancelled || parentCancelled;
  const canAddSubtask = !isSubtask && !todo.cancelled;
  // Subtasks move with their parent, never on their own.
  const move = isSubtask ? undefined : onMove;
  const subtaskProgress = progress(subtasks.map((t) => todo.cancelled ? { ...t, cancelled: true } : t));

  useEffect(() => {
    if (editing) {
      setEditValue(todo.content);
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editing, todo.content]);

  function commitEdit() {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== todo.content) onEdit(todo.id, trimmed);
    setEditing(false);
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') commitEdit();
    if (e.key === 'Escape') setEditing(false);
  }

  const parsedDate = date ? parseISO(date) : null;
  const prevDate = parsedDate ? format(subDays(parsedDate, 1), 'yyyy-MM-dd') : null;
  const nextDate = parsedDate ? format(addDays(parsedDate, 1), 'yyyy-MM-dd') : null;
  const isFriday = parsedDate?.getDay() === 5;
  const nextMonday = parsedDate && isFriday ? format(addDays(parsedDate, 3), 'yyyy-MM-dd') : null;
  const isMonday = parsedDate?.getDay() === 1;
  const prevFriday = parsedDate && isMonday ? format(subDays(parsedDate, 3), 'yyyy-MM-dd') : null;

  const row = (
    <div className="group flex items-center gap-1 rounded px-1 py-1 hover:bg-muted/40 pointer-coarse:py-0">
      <button
        className="flex shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/40 hover:text-muted-foreground active:cursor-grabbing pointer-coarse:h-11 pointer-coarse:w-9"
        aria-label="Drag to reorder"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-3.5 w-3.5 pointer-coarse:h-5 pointer-coarse:w-5" />
      </button>
      <button
        onClick={() => onToggle(todo.id, !todo.completed)}
        disabled={cancelled}
        className="group/check flex h-5 w-5 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
        aria-label={todo.completed ? 'Mark incomplete' : 'Mark complete'}
      >
        <span
          className={[
            'flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-colors pointer-coarse:h-6 pointer-coarse:w-6',
            todo.completed
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-muted-foreground/40 bg-transparent group-hover/check:border-primary',
          ].join(' ')}
        >
          {todo.completed && <Check className="h-2.5 w-2.5 pointer-coarse:h-4 pointer-coarse:w-4" strokeWidth={3} />}
        </span>
      </button>
      {editing ? (
        <input
          ref={editInputRef}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={handleEditKeyDown}
          maxLength={500}
          className="min-w-0 flex-1 rounded border border-input bg-transparent px-1 text-sm leading-snug outline-none focus:border-primary pointer-coarse:h-10 pointer-coarse:px-2"
        />
      ) : (
        <span className={[
          'min-w-0 flex-1 break-words text-sm leading-snug pointer-coarse:py-2 pointer-coarse:text-base',
          cancelled ? 'line-through text-muted-foreground/60 italic' : todo.completed ? 'line-through text-muted-foreground' : 'text-foreground',
        ].join(' ')}>
          {todo.content}
        </span>
      )}
      {subtaskProgress.total > 0 && (
        <span className="shrink-0 text-xs text-muted-foreground" aria-label={`${subtaskProgress.done} of ${subtaskProgress.total} subtasks done`}>
          {subtaskProgress.done}/{subtaskProgress.total}
        </span>
      )}
      {canAddSubtask && (
        <button
          onClick={() => setAddingSubtask(true)}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:hidden text-muted-foreground hover:text-foreground"
          aria-label="Add subtask"
          title="Add subtask"
        >
          <ListPlus className="h-3 w-3" />
        </button>
      )}
      <button
        onClick={() => setEditing(true)}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:hidden text-muted-foreground hover:text-foreground"
        aria-label="Edit task"
      >
        <Pencil className="h-3 w-3" />
      </button>
      <button
        onClick={() => onCancel(todo.id, !todo.cancelled)}
        disabled={parentCancelled}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:hidden text-muted-foreground hover:text-foreground"
        aria-label={todo.cancelled ? 'Restore task' : 'Cancel task'}
        title={todo.cancelled ? 'Restore task' : 'Cancel task'}
      >
        {todo.cancelled ? <Undo2 className="h-3 w-3" /> : <Ban className="h-3 w-3" />}
      </button>
      <button
        onClick={() => onRemove(todo.id)}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:hidden text-muted-foreground hover:text-destructive"
        aria-label="Delete task"
      >
        <Trash2 className="h-3 w-3" />
      </button>
      <button
        onClick={() => setSheetOpen(true)}
        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded text-muted-foreground active:bg-accent pointer-coarse:flex"
        aria-label="Task actions"
      >
        <EllipsisVertical className="h-5 w-5" />
      </button>
    </div>
  );

  return (
    <li
      ref={setNodeRef}
      // Translate, not Transform: parents with subtasks differ in height and must not be scaled.
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
    >
      <TodoActionSheet
        todo={todo}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        moveTargets={prevDate && nextDate ? { prevDate, nextDate, nextMonday, prevFriday } : null}
        onAddSubtask={canAddSubtask ? () => setAddingSubtask(true) : undefined}
        onEdit={() => setEditing(true)}
        onCancel={parentCancelled ? undefined : () => onCancel(todo.id, !todo.cancelled)}
        onRemove={() => onRemove(todo.id)}
        onMove={move ? (target) => move(todo.id, target) : undefined}
        onRequestCustomMove={move && onRequestCustomMove ? () => onRequestCustomMove(todo.id, todo.entryDate) : undefined}
      />
      <ContextMenu>
        <ContextMenuTrigger>{row}</ContextMenuTrigger>
        <ContextMenuContent>
          {canAddSubtask && (
            <ContextMenuItem onClick={() => setAddingSubtask(true)}>
              Add subtask
            </ContextMenuItem>
          )}
          {!parentCancelled && (
            <ContextMenuItem onClick={() => onCancel(todo.id, !todo.cancelled)}>
              {todo.cancelled ? 'Restore task' : 'Cancel task'}
            </ContextMenuItem>
          )}
          {isSubtask && (
            <ContextMenuItem onClick={() => onRemove(todo.id)}>
              Delete task
            </ContextMenuItem>
          )}
          {move && prevDate && nextDate && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => move(todo.id, prevDate)}>
                Move to previous day
              </ContextMenuItem>
              <ContextMenuItem onClick={() => move(todo.id, nextDate)}>
                Move to next day
              </ContextMenuItem>
              {nextMonday && (
                <ContextMenuItem onClick={() => move(todo.id, nextMonday)}>
                  Move to next Monday
                </ContextMenuItem>
              )}
              {prevFriday && (
                <ContextMenuItem onClick={() => move(todo.id, prevFriday)}>
                  Move to previous Friday
                </ContextMenuItem>
              )}
              {onRequestCustomMove && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem onClick={() => onRequestCustomMove(todo.id, todo.entryDate)}>
                    Move to custom date…
                  </ContextMenuItem>
                </>
              )}
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {(subtasks.length > 0 || addingSubtask) && (
        <div className="ml-6 space-y-0.5 border-l pl-1">
          {subtasks.length > 0 && (
            <SortableContext items={subtasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-0.5" aria-label={`Subtasks of ${todo.content}`}>
                {subtasks.map((subtask) => (
                  <SortableTodoItem
                    key={subtask.id}
                    todo={subtask}
                    parentCancelled={todo.cancelled}
                    onAdd={onAdd}
                    onToggle={onToggle}
                    onCancel={onCancel}
                    onRemove={onRemove}
                    onEdit={onEdit}
                  />
                ))}
              </ul>
            </SortableContext>
          )}
          {addingSubtask && (
            <SubtaskInput
              onAdd={(content) => onAdd(content, todo.id)}
              onClose={() => setAddingSubtask(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** Stays open after adding, so several subtasks can be typed in a row. */
function SubtaskInput({ onAdd, onClose }: { onAdd: (content: string) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Deferred so a closing menu or action sheet can't take focus back.
    const timer = setTimeout(() => ref.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
    if (e.key !== 'Enter') return;
    const content = value.trim();
    if (!content) return;
    setValue('');
    onAdd(content).catch(() => toast.error('Failed to add subtask'));
  }

  return (
    <div className="flex items-center gap-1.5 py-1">
      <Input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Add a subtask…"
        aria-label="New subtask"
        className="h-7 text-sm pointer-coarse:h-11"
        maxLength={500}
      />
      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11" onClick={onClose} aria-label="Close subtask input">
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

interface TodoListProps {
  todos: Todo[];
  loading: boolean;
  date?: string;
  onAdd: (content: string, parentId?: string) => Promise<void>;
  onToggle: (id: string, completed: boolean) => void;
  onCancel: (id: string, cancelled: boolean) => void;
  onRemove: (id: string) => void;
  onEdit: (id: string, content: string) => void;
  /** Receives one sibling group (top-level tasks, or one parent's subtasks) in its new order. */
  onReorder: (group: Todo[]) => Promise<void>;
  onMove?: (id: string, targetDate: string) => void;
  onExpand?: () => void;
}

export function TodoList({ todos, loading, date, onAdd, onToggle, onCancel, onRemove, onEdit, onReorder, onMove, onExpand }: TodoListProps) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [customMoveTodo, setCustomMoveTodo] = useState<{ id: string; entryDate: string } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleAdd() {
    const content = input.trim();
    if (!content) return;
    setInput('');
    onAdd(content).catch(() => toast.error('Failed to add task'));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') handleAdd();
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const group = reorderGroup(todos, String(active.id), String(over.id));
    if (group) onReorder(group);
  }

  // Only siblings are drop targets, so a drag can't leave its group.
  const siblingCollision: CollisionDetection = (args) => {
    const parentOf = (id: unknown) => todos.find((t) => t.id === id)?.parentId;
    const parentId = parentOf(args.active.id);
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => parentOf(c.id) === parentId),
    });
  };

  const groups = groupTodos(todos);
  const { done, total } = progress(todos);

  if (loading) {
    return (
      <div className="space-y-2">
        <div className="h-3 w-12 animate-pulse rounded bg-muted" />
        <div className="h-6 w-full animate-pulse rounded bg-muted" />
        <div className="h-6 w-3/4 animate-pulse rounded bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Tasks</Label>
        <div className="flex items-center gap-1">
          {todos.length > 0 && (
            <span className="text-xs text-muted-foreground">{done}/{total}</span>
          )}
          {onExpand && (
            <Button variant="ghost" size="icon" className="h-6 w-6 pointer-coarse:h-10 pointer-coarse:w-10" onClick={onExpand} aria-label="Open full todo view">
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {todos.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={siblingCollision} onDragEnd={handleDragEnd}>
          <SortableContext items={groups.map((g) => g.todo.id)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-0.5">
              {groups.map(({ todo, children }) => (
                <SortableTodoItem
                  key={todo.id}
                  todo={todo}
                  subtasks={children}
                  date={date}
                  onAdd={onAdd}
                  onToggle={onToggle}
                  onCancel={onCancel}
                  onRemove={onRemove}
                  onEdit={onEdit}
                  onMove={onMove}
                  onRequestCustomMove={onMove ? (id, entryDate) => setCustomMoveTodo({ id, entryDate }) : undefined}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <div className="flex gap-1.5">
        <Input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Add a task…"
          className="h-7 text-sm pointer-coarse:h-11"
          maxLength={500}
        />
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11"
          onClick={handleAdd}
          disabled={!input.trim()}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      <Dialog open={customMoveTodo !== null} onOpenChange={/* v8 ignore next -- @preserve: only ever reports closing */ (open) => { if (!open) setCustomMoveTodo(null); }}>
        <DialogContent showCloseButton={false} className="w-fit p-2 sm:p-4">
          <DialogHeader>
            <DialogTitle>Move to date</DialogTitle>
          </DialogHeader>
          {customMoveTodo && (
            <Calendar
              mode="single"
              selected={parseISO(customMoveTodo.entryDate)}
              defaultMonth={parseISO(customMoveTodo.entryDate)}
              onSelect={(day) => {
                if (day && onMove) {
                  onMove(customMoveTodo.id, format(day, 'yyyy-MM-dd'));
                  setCustomMoveTodo(null);
                }
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
