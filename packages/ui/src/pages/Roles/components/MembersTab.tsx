import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useApplyTuples, useFindUserRoles } from '@api/roles';
import { memberTuple } from '@utils/roles';
import { normalizeUser } from '@utils/tuples';
import {
  App,
  Button,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';

const { Text } = Typography;

interface MembersTabProps {
  roleCode: string;
  members: string[];
}

export function MembersTab({ roleCode, members }: MembersTabProps) {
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
      message.error(`Failed to add members: ${(error as Error).message}`);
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
        <Select
          mode="tags"
          open={false}
          value={adding}
          onChange={setAdding}
          tokenSeparators={[',', ' ', '\n']}
          placeholder="Paste user ids: user:<uuid> or just the uuid"
          style={{ width: '100%' }}
          suffixIcon={null}
        />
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
            render: (_, user: string) => <Text code>{user}</Text>,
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
          <Button key="both" loading={apply.isPending} onClick={() => write(toAdd)}>
            Add anyway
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
            csops expects one role per user. Move removes their other roles, Add anyway keeps both.
          </Text>
          {conflicts &&
            Object.entries(conflicts).map(([user, roles]) => (
              <Text key={user}>
                <Text code>{user}</Text> holds {roles.join(', ')}
              </Text>
            ))}
        </Space>
      </Modal>
    </Space>
  );
}
