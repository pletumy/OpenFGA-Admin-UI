import { DeleteOutlined, PlusOutlined, WarningOutlined } from '@ant-design/icons';
import { useDirectoryUser } from '@api/directory';
import { useApplyTuples, useFindUserRoles } from '@api/roles';
import { ApiError } from '@api/session';
import { UserCell } from '@components/User/UserCell';
import { UserPicker } from '@components/User/UserPicker';
import { memberTuple } from '@utils/roles';
import { normalizeUser } from '@utils/tuples';
import { App, Button, Empty, Input, Modal, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { useMemo, useState } from 'react';

const { Text } = Typography;

interface MembersTabProps {
  roleCode: string;
  members: string[];
  /** `user:<uuid>` -> role code, for every role in the store. */
  roleOf: Map<string, string>;
}

/** The app DB and OpenFGA disagree on this user's role (OpenFGA is the source of truth). */
function DriftTag({ user, roleCode }: { user: string; roleCode: string }) {
  const { data } = useDirectoryUser(user);
  if (!data?.role_code || data.role_code === roleCode) return null;
  return (
    <Tag
      color="warning"
      variant="filled"
      icon={<WarningOutlined />}
      style={{ marginInlineStart: 8 }}
    >
      app DB: {data.role_code}
    </Tag>
  );
}

export function MembersTab({ roleCode, members, roleOf }: MembersTabProps) {
  const { message } = App.useApp();
  const apply = useApplyTuples();
  const findRoles = useFindUserRoles();
  const [adding, setAdding] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [checking, setChecking] = useState(false);
  const [conflicts, setConflicts] = useState<Record<string, string[]> | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => m.toLowerCase().includes(q)).sort();
  }, [members, query]);

  const toAdd = [...new Set(adding.map((u) => normalizeUser(u)).filter(Boolean))].filter(
    (u) => !members.includes(u)
  );

  const write = async (users: string[], moveFrom?: Record<string, string[]>) => {
    const deletes = Object.entries(moveFrom ?? {}).flatMap(([user, roles]) =>
      roles.map((r) => memberTuple(r, user))
    );
    try {
      await apply.mutateAsync({ writes: users.map((u) => memberTuple(roleCode, u)), deletes });
      message.success(`Added ${users.length} ${users.length === 1 ? 'member' : 'members'}`);
      setAdding([]);
      setConflicts(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ONE_ROLE_VIOLATION') {
        message.error('A user can hold only one role. Use Move to switch roles.');
      } else {
        message.error(`Failed to add members: ${(error as Error).message}`);
      }
    }
  };

  const handleAdd = async () => {
    setChecking(true);
    try {
      const found: Record<string, string[]> = {};
      for (const user of toAdd) {
        const others = (await findRoles(user)).filter((r) => r !== roleCode);
        if (others.length > 0) found[user] = others;
      }
      if (Object.keys(found).length > 0) setConflicts(found);
      else await write(toAdd);
    } catch (error) {
      message.error(`Could not check existing roles: ${(error as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  const handleRemove = async (user: string) => {
    try {
      await apply.mutateAsync({ deletes: [memberTuple(roleCode, user)] });
      message.success('Member removed');
    } catch (error) {
      message.error(`Failed to remove member: ${(error as Error).message}`);
    }
  };

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space.Compact style={{ width: '100%' }}>
        <UserPicker value={adding} onChange={setAdding} roleOf={roleOf} currentRole={roleCode} />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={toAdd.length === 0}
          loading={checking || apply.isPending}
          onClick={handleAdd}
        >
          Add {toAdd.length > 0 ? toAdd.length : ''}
        </Button>
      </Space.Compact>

      <Input.Search
        allowClear
        placeholder="Filter members"
        onChange={(e) => setQuery(e.target.value)}
        style={{ maxWidth: 320 }}
      />

      <Table
        size="middle"
        rowKey={(u) => u}
        dataSource={visible}
        pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={members.length === 0 ? 'No members yet' : 'No members match'}
            />
          ),
        }}
        columns={[
          {
            title: `Members (${members.length})`,
            key: 'user',
            render: (_, user: string) => (
              <span style={{ display: 'flex', alignItems: 'center' }}>
                <UserCell subject={user} />
                <DriftTag user={user} roleCode={roleCode} />
              </span>
            ),
          },
          {
            title: '',
            key: 'actions',
            width: 64,
            align: 'right',
            render: (_, user: string) => (
              <Popconfirm
                title={`Remove ${user} from ${roleCode}?`}
                okText="Remove"
                okButtonProps={{ danger: true }}
                onConfirm={() => handleRemove(user)}
              >
                <Button
                  type="text"
                  size="small"
                  danger
                  aria-label="Remove member"
                  icon={<DeleteOutlined />}
                />
              </Popconfirm>
            ),
          },
        ]}
      />

      <Modal
        open={!!conflicts}
        title="Some users already have a role"
        onCancel={() => setConflicts(null)}
        footer={[
          <Button key="cancel" onClick={() => setConflicts(null)}>
            Cancel
          </Button>,
          <Button
            key="move"
            type="primary"
            loading={apply.isPending}
            onClick={() => write(toAdd, conflicts ?? undefined)}
          >
            Move to {roleCode}
          </Button>,
        ]}
      >
        <Space orientation="vertical" size={4}>
          <Text type="secondary">
            A user can hold only one role. Move removes their current role and adds {roleCode}.
          </Text>
          {conflicts &&
            Object.entries(conflicts).map(([user, roles]) => (
              <Text key={user}>
                <UserCell subject={user} /> holds {roles.join(', ')}
              </Text>
            ))}
        </Space>
      </Modal>
    </Space>
  );
}
