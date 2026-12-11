import { DeleteOutlined, PlusOutlined, TableOutlined } from '@ant-design/icons';
import { useAuthorizationModel } from '@api/openfga';
import { useApplyTuples, useRoleData } from '@api/roles';
import { UserCell } from '@components/User/UserCell';
import {
  EVERYONE,
  memberTuple,
  permsToTuples,
  supportedRelations,
  usersWithManyRoles,
} from '@utils/roles';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Empty,
  Input,
  Menu,
  Popconfirm,
  Space,
  Spin,
  Tabs,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CompareModal } from './components/CompareModal';
import { CreateRoleModal } from './components/CreateRoleModal';
import { MembersTab } from './components/MembersTab';
import { PermissionsTab } from './components/PermissionsTab';

const { Title, Text } = Typography;

export default function RoleManagementPage() {
  const { message } = App.useApp();
  const [params, setParams] = useSearchParams();
  const { data: model } = useAuthorizationModel();
  const { data, isLoading, isError, error, refetch, hasTypes, modelLoaded } = useRoleData();
  const apply = useApplyTuples();

  const [drafts, setDrafts] = useState<Record<string, Set<string>>>({});
  const [created, setCreated] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [comparing, setComparing] = useState(false);

  const supported = useMemo(() => supportedRelations(model), [model]);
  const roles = useMemo(
    () => [...new Set([...(data?.roles ?? []), ...created])].sort((a, b) => a.localeCompare(b)),
    [data, created]
  );
  const selected = params.get('role') ?? roles[0] ?? EVERYONE;
  const tab =
    params.get('tab') === 'permissions' || selected === EVERYONE ? 'permissions' : 'members';

  const saved = (code: string) => data?.matrix.get(code) ?? new Set<string>();
  const draftOf = (code: string) => drafts[code] ?? saved(code);
  const isDirty = (code: string) => {
    const d = drafts[code];
    if (!d) return false;
    const s = saved(code);
    return d.size !== s.size || [...d].some((k) => !s.has(k));
  };
  const granted = useMemo(
    () => new Set([...(data?.matrix.values() ?? [])].flatMap((s) => [...s])),
    [data]
  );

  const setParam = (next: Record<string, string>) => {
    const copy = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) copy.set(k, v);
    setParams(copy, { replace: true });
  };

  const toggle = (code: string, key: string) =>
    setDrafts((prev) => {
      const next = new Set(prev[code] ?? saved(code));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, [code]: next };
    });

  const clearDraft = (code: string) =>
    setDrafts((prev) => {
      const { [code]: _removed, ...rest } = prev;
      return rest;
    });

  const deleteRole = async (code: string) => {
    const deletes = [
      ...permsToTuples(code, [...saved(code)]),
      ...(data?.members.get(code) ?? []).map((u) => memberTuple(code, u)),
    ];
    try {
      await apply.mutateAsync({ deletes });
      setCreated((prev) => prev.filter((c) => c !== code));
      clearDraft(code);
      setParam({ role: EVERYONE });
      message.success(`Role ${code} deleted`);
    } catch (e) {
      message.error(`Failed to delete role: ${(e as Error).message}`);
    }
  };

  if (modelLoaded && !hasTypes) {
    return (
      <Alert
        type="warning"
        showIcon
        title="This page needs the types `role` and `module` in the current authorization model"
      />
    );
  }
  if (isError) {
    return (
      <Alert
        type="error"
        showIcon
        title={(error as Error).message}
        action={<Button onClick={() => refetch()}>Retry</Button>}
      />
    );
  }
  if (isLoading || !data) return <Spin />;

  const visibleRoles = roles.filter((r) => r.toLowerCase().includes(query.trim().toLowerCase()));
  const members = data.members.get(selected) ?? [];
  const roleOf = new Map<string, string>();
  for (const [code, users] of data.members) for (const user of users) roleOf.set(user, code);
  const multiRole = usersWithManyRoles(data.members);
  const isEveryone = selected === EVERYONE;
  const knownRole = data.roles.includes(selected);

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      {multiRole.size > 0 && (
        <Alert
          type="warning"
          showIcon
          title={`${multiRole.size} ${multiRole.size === 1 ? 'user holds' : 'users hold'} more than one role`}
          description={
            <Space orientation="vertical" size={4}>
              <Text type="secondary">
                A user should have one role. Remove the extra ones from the role's Members tab.
              </Text>
              {[...multiRole].map(([user, userRoles]) => (
                <span key={user} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <UserCell subject={user} />
                  <Text>{userRoles.join(', ')}</Text>
                </span>
              ))}
            </Space>
          }
        />
      )}
      <Card size="small">
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              Roles
            </Title>
            <Text type="secondary">Who holds which role, and what each role can do</Text>
          </div>
          <Space>
            <Button icon={<TableOutlined />} onClick={() => setComparing(true)}>
              Compare roles
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              Create role
            </Button>
          </Space>
        </Space>
      </Card>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(240px, 300px) minmax(0, 1fr)',
          gap: 16,
          alignItems: 'start',
        }}
      >
        <Card size="small" styles={{ body: { padding: 8 } }}>
          <Space orientation="vertical" size={8} style={{ width: '100%' }}>
            <Input.Search
              allowClear
              placeholder="Search roles"
              onChange={(e) => setQuery(e.target.value)}
            />
            <Menu
              mode="inline"
              style={{ border: 'none' }}
              selectedKeys={[selected]}
              onClick={({ key }) => setParam({ role: key })}
              items={[
                ...visibleRoles.map((code) => ({
                  key: code,
                  label: (
                    <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                      <span>
                        <Text code>{code}</Text>
                        {isDirty(code) && <Badge status="processing" style={{ marginLeft: 8 }} />}
                      </span>
                      <Text type="secondary" className="tuple-count">
                        {data.members.get(code)?.length ?? 0}
                      </Text>
                    </Space>
                  ),
                })),
                { type: 'divider' as const },
                {
                  key: EVERYONE,
                  label: (
                    <Space>
                      Everyone
                      {isDirty(EVERYONE) && <Badge status="processing" />}
                    </Space>
                  ),
                },
              ]}
            />
          </Space>
        </Card>

        <Card
          size="small"
          title={
            <Space orientation="vertical" size={0}>
              <Text strong>{isEveryone ? 'Everyone' : selected}</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {isEveryone
                  ? 'Default for every user (user:*), including users without a role'
                  : `role:${selected}#assignee · ${members.length} members`}
              </Text>
            </Space>
          }
          extra={
            !isEveryone && (
              <Popconfirm
                title={`Delete role ${selected}?`}
                description="Removes its members and its module permissions. Tuples on records (step_role, participant_role) are not touched."
                okText="Delete"
                okButtonProps={{ danger: true }}
                onConfirm={() => deleteRole(selected)}
              >
                <Button danger icon={<DeleteOutlined />} loading={apply.isPending}>
                  Delete role
                </Button>
              </Popconfirm>
            )
          }
        >
          {!isEveryone && !knownRole && !created.includes(selected) ? (
            <Empty description="Select a role" />
          ) : (
            <Tabs
              activeKey={tab}
              onChange={(k) => setParam({ tab: k })}
              items={[
                ...(isEveryone
                  ? []
                  : [
                      {
                        key: 'members',
                        label: `Members (${members.length})`,
                        children: (
                          <MembersTab roleCode={selected} members={members} roleOf={roleOf} />
                        ),
                      },
                    ]),
                {
                  key: 'permissions',
                  label: 'Permissions',
                  children: (
                    <PermissionsTab
                      roleCode={selected}
                      modules={data.modules}
                      supported={supported}
                      granted={granted}
                      saved={saved(selected)}
                      draft={draftOf(selected)}
                      onToggle={(key) => toggle(selected, key)}
                      onReset={() => clearDraft(selected)}
                      onSaved={() => clearDraft(selected)}
                    />
                  ),
                },
              ]}
            />
          )}
        </Card>
      </div>

      <CreateRoleModal
        open={creating}
        existing={roles}
        onCreate={(code) => {
          setCreated((prev) => [...prev, code]);
          setParam({ role: code, tab: 'permissions' });
        }}
        onClose={() => setCreating(false)}
      />
      <CompareModal
        open={comparing}
        onClose={() => setComparing(false)}
        roles={roles}
        modules={data.modules}
        relations={supported.role}
        matrix={data.matrix}
      />
    </Space>
  );
}
