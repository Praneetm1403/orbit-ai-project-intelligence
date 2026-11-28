import { Link } from 'react-router';
import { can } from '@orbit/shared';
import { Card } from '../../components/ui';
import { useWorkspace } from './useWorkspace';

/**
 * Workspace overview. Projects arrive in M3, so for now this is an honest empty state
 * rather than placeholder metrics.
 */
export function WorkspaceHome() {
  const { data: workspace } = useWorkspace();
  if (!workspace) return null;
  const canWrite = can(workspace.role, 'project.write');

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
      <Card className="mt-6 flex flex-col items-start gap-2 border-dashed">
        <h2 className="font-semibold">No projects yet</h2>
        <p className="max-w-prose text-sm text-muted">
          Projects, tasks and the dependency graph are coming in the next milestone.
          {canWrite
            ? ' Meanwhile you can invite your team from the Members page.'
            : ' You have read-only access to this workspace.'}
        </p>
        <Link to="members" className="mt-2 text-sm font-medium text-accent hover:underline">
          View members →
        </Link>
      </Card>
    </div>
  );
}
