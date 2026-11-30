import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskResponseSchema,
  updateTaskRequestSchema,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '@orbit/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { Alert, Button, Field, SelectField, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { apiFieldErrors, orNull, zodFieldErrors, type FieldErrors } from '../../lib/form';
import { useMembers } from '../workspaces/useWorkspace';
import { DependenciesPanel } from './DependenciesPanel';
import { priorityLabel, taskStatusLabel } from './labels';
import { projectKeys, projectPath } from './queries';

type Values = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  isMilestone: boolean;
  assigneeId: string;
  startDate: string;
  dueDate: string;
  estimatedDays: string;
  blockedReason: string;
};

const fromTask = (t: Task): Values => ({
  title: t.title,
  description: t.description ?? '',
  status: t.status,
  priority: t.priority,
  isMilestone: t.isMilestone,
  assigneeId: t.assignee?.id ?? '',
  startDate: t.startDate ?? '',
  dueDate: t.dueDate ?? '',
  estimatedDays: t.estimatedDays === null ? '' : String(t.estimatedDays),
  blockedReason: t.blockedReason ?? '',
});

/**
 * Edits one task. The save sends `version`: the version this form was opened with. If someone
 * else saved in the meantime the server answers 409 VERSION_CONFLICT; we then show what
 * happened and let the user load the latest version instead of overwriting the other change.
 */
export function TaskEditor({
  slug,
  projectId,
  task,
  canWrite,
  onClose,
}: {
  slug: string;
  projectId: string;
  task: Task;
  canWrite: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const members = useMembers();
  const [base, setBase] = useState<Task>(task);
  const [values, setValues] = useState<Values>(() => fromTask(task));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const taskUrl = `${projectPath(slug, projectId)}/tasks/${task.id}`;
  const refreshProject = () => queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });

  const save = useMutation({
    mutationFn: async (body: unknown) => (await api.patch(taskUrl, body, taskResponseSchema)).task,
    onSuccess: async () => {
      await refreshProject();
      onClose();
    },
    onError: (err) => setErrors(apiFieldErrors(err)),
  });

  const reload = useMutation({
    mutationFn: async () => (await api.get(taskUrl, taskResponseSchema)).task,
    onSuccess: async (latest) => {
      setBase(latest);
      setValues(fromTask(latest));
      setErrors({});
      save.reset();
      await refreshProject();
    },
  });

  const remove = useMutation({
    mutationFn: () => api.send('DELETE', taskUrl),
    onSuccess: async () => {
      await refreshProject();
      onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const estimate = values.estimatedDays.trim();
    const body = {
      version: base.version,
      title: values.title,
      description: values.description,
      status: values.status,
      priority: values.priority,
      isMilestone: values.isMilestone,
      assigneeId: orNull(values.assigneeId),
      startDate: orNull(values.startDate),
      dueDate: orNull(values.dueDate),
      estimatedDays: values.isMilestone ? 0 : estimate === '' ? null : Number(estimate),
      blockedReason: values.status === 'BLOCKED' ? values.blockedReason : null,
    };
    const parsed = updateTaskRequestSchema.safeParse(body);
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  const conflict = save.error instanceof ApiError && save.error.code === 'VERSION_CONFLICT';
  const disabled = !canWrite;

  return (
    <>
      <Modal open onClose={onClose} title={canWrite ? 'Edit task' : 'Task'} wide>
        <form onSubmit={submit} noValidate className="space-y-4">
          {conflict ? (
            <Alert>
              <p>{errorMessage(save.error)}</p>
              <p className="mt-1">Loading the latest version will discard your unsaved edits.</p>
              <Button
                variant="secondary"
                className="mt-2"
                onClick={() => reload.mutate()}
                disabled={reload.isPending}
              >
                {reload.isPending ? 'Loading…' : 'Load latest version'}
              </Button>
            </Alert>
          ) : save.isError && !Object.keys(errors).length ? (
            <Alert>{errorMessage(save.error)}</Alert>
          ) : null}

          <fieldset disabled={disabled} className="space-y-4">
            <Field
              label="Title"
              value={values.title}
              onChange={(e) => set('title', e.target.value)}
              error={errors.title}
            />
            <TextAreaField
              label="Description"
              value={values.description}
              onChange={(e) => set('description', e.target.value)}
              error={errors.description}
              rows={3}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField
                label="Status"
                value={values.status}
                onChange={(e) => set('status', e.target.value as TaskStatus)}
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {taskStatusLabel[s]}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Priority"
                value={values.priority}
                onChange={(e) => set('priority', e.target.value as TaskPriority)}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabel[p]}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Assignee"
                value={values.assigneeId}
                onChange={(e) => set('assigneeId', e.target.value)}
                error={errors.assigneeId}
              >
                <option value="">Unassigned</option>
                {(members.data ?? []).map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </SelectField>
            </div>
            {values.status === 'BLOCKED' ? (
              <Field
                label="What is it blocked on?"
                value={values.blockedReason}
                onChange={(e) => set('blockedReason', e.target.value)}
                error={errors.blockedReason}
              />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label="Start date"
                type="date"
                value={values.startDate}
                onChange={(e) => set('startDate', e.target.value)}
                error={errors.startDate}
              />
              <Field
                label="Due date"
                type="date"
                value={values.dueDate}
                onChange={(e) => set('dueDate', e.target.value)}
                error={errors.dueDate}
              />
              <Field
                label="Estimate (days)"
                type="number"
                min={0}
                max={365}
                inputMode="numeric"
                value={values.isMilestone ? '0' : values.estimatedDays}
                onChange={(e) => set('estimatedDays', e.target.value)}
                error={errors.estimatedDays}
                disabled={values.isMilestone}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={values.isMilestone}
                onChange={(e) => set('isMilestone', e.target.checked)}
                className="size-4 accent-accent"
              />
              Milestone (a point in time, with no duration)
            </label>
          </fieldset>

          <DependenciesPanel slug={slug} projectId={projectId} task={task} canWrite={canWrite} />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {canWrite ? (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete task
              </Button>
            ) : (
              <span className="text-sm text-muted">You have read-only access.</span>
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                {canWrite ? 'Cancel' : 'Close'}
              </Button>
              {canWrite ? (
                <Button type="submit" disabled={save.isPending || conflict}>
                  {save.isPending ? 'Saving…' : 'Save'}
                </Button>
              ) : null}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this task?"
        confirmLabel="Delete task"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      >
        <p>“{task.title}” will be removed. The deletion is recorded in the project’s activity.</p>
        {remove.isError ? <p className="mt-2 text-danger">{errorMessage(remove.error)}</p> : null}
      </ConfirmDialog>
    </>
  );
}
