import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createProjectRequestSchema,
  PROJECT_STATUSES,
  projectResponseSchema,
  updateProjectRequestSchema,
  type Project,
  type ProjectStatus,
} from '@orbit/shared';
import { Modal } from '../../components/Modal';
import { Alert, Button, Field, SelectField, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { apiFieldErrors, orNull, zodFieldErrors, type FieldErrors } from '../../lib/form';
import { projectStatusLabel } from './labels';
import { projectKeys, projectPath } from './queries';

type Values = {
  name: string;
  description: string;
  status: ProjectStatus;
  startDate: string;
  targetDate: string;
};

const fromProject = (p?: Project): Values => ({
  name: p?.name ?? '',
  description: p?.description ?? '',
  status: p?.status ?? 'PLANNING',
  startDate: p?.startDate ?? '',
  targetDate: p?.targetDate ?? '',
});

/**
 * Create a project, or edit one (when `project` is given). Input is checked with the same
 * shared Zod schema the server uses, so most mistakes are caught before a request is sent;
 * the server still validates everything again.
 */
export function ProjectFormModal({
  slug,
  project,
  open,
  onClose,
  onSaved,
}: {
  slug: string;
  project?: Project;
  open: boolean;
  onClose: () => void;
  onSaved?: (project: Project) => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Values>(() => fromProject(project));
  const [errors, setErrors] = useState<FieldErrors>({});
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const save = useMutation({
    mutationFn: async (body: unknown) =>
      project
        ? (await api.patch(projectPath(slug, project.id), body, projectResponseSchema)).project
        : (await api.post(projectPath(slug), body, projectResponseSchema)).project,
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });
      onSaved?.(saved);
      onClose();
    },
    onError: async (err) => {
      setErrors(apiFieldErrors(err));
      // Someone else saved first: fetch their version so reopening starts from it.
      if (project && err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        await queryClient.invalidateQueries({ queryKey: projectKeys.one(slug, project.id) });
      }
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      name: values.name,
      description: values.description,
      status: values.status,
      startDate: orNull(values.startDate),
      targetDate: orNull(values.targetDate),
      ...(project ? { version: project.version } : {}),
    };
    const schema = project ? updateProjectRequestSchema : createProjectRequestSchema;
    const parsed = schema.safeParse(body);
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  const conflict = save.error instanceof ApiError && save.error.code === 'VERSION_CONFLICT';

  return (
    <Modal open={open} onClose={onClose} title={project ? 'Edit project' : 'New project'}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {save.isError && !Object.keys(errors).length ? (
          <Alert>
            {errorMessage(save.error)}
            {conflict ? ' Close this dialog to load the latest version.' : null}
          </Alert>
        ) : null}
        <Field
          label="Name"
          value={values.name}
          onChange={(e) => set('name', e.target.value)}
          error={errors.name}
          autoFocus
        />
        <TextAreaField
          label="Description (optional)"
          value={values.description}
          onChange={(e) => set('description', e.target.value)}
          error={errors.description}
          rows={3}
        />
        <SelectField
          label="Status"
          value={values.status}
          onChange={(e) => set('status', e.target.value as ProjectStatus)}
        >
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {projectStatusLabel[s]}
            </option>
          ))}
        </SelectField>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Start date"
            type="date"
            value={values.startDate}
            onChange={(e) => set('startDate', e.target.value)}
            error={errors.startDate}
          />
          <Field
            label="Target date"
            type="date"
            value={values.targetDate}
            onChange={(e) => set('targetDate', e.target.value)}
            error={errors.targetDate}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : project ? 'Save changes' : 'Create project'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
