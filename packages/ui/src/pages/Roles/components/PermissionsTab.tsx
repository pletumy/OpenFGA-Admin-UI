import { InfoCircleOutlined } from '@ant-design/icons';
import { useApplyTuples } from '@api/roles';
import {
  diffPerms,
  EVERYONE,
  humanize,
  moduleId,
  permKey,
  permsToTuples,
  splitPermKey,
} from '@utils/roles';
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Modal,
  Row,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';

const { Text } = Typography;

interface PermissionsTabProps {
  roleCode: string;
  modules: string[];
  /** relations the role / `user:*` can hold on a module, from the model */
  supported: { role: string[]; wildcard: string[] };
  /** everything granted to any role, to hide actions nobody uses */
  granted: Set<string>;
  saved: Set<string>;
  draft: Set<string>;
  onToggle: (key: string) => void;
  onReset: () => void;
  onSaved: () => void;
}

export function PermissionsTab({
  roleCode,
  modules,
  supported,
  granted,
  saved,
  draft,
  onToggle,
  onReset,
  onSaved,
}: PermissionsTabProps) {
  const { notification, message } = App.useApp();
  const apply = useApplyTuples();
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const isEveryone = roleCode === EVERYONE;
  const diff = useMemo(() => diffPerms(saved, draft), [saved, draft]);
  const pending = diff.added.length + diff.removed.length;

  const save = async () => {
    try {
      await apply.mutateAsync({
        writes: permsToTuples(roleCode, diff.added),
        deletes: permsToTuples(roleCode, diff.removed),
      });
      notification.success({
        message: 'Permissions saved',
        description: `${diff.added.length} added, ${diff.removed.length} removed`,
        duration: 4,
      });
      setConfirming(false);
      onSaved();
    } catch (error) {
      message.error(`Failed to save: ${(error as Error).message}`, 8);
    }
  };

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space>
        <Switch size="small" checked={showAll} onChange={setShowAll} />
        <Text type="secondary">Show all actions the model allows</Text>
      </Space>

      <Row gutter={[16, 16]}>
        {modules.map((id) => {
          const object = `module:${id}`;
          const relations = supported.role.filter(
            (rel) => showAll || granted.has(permKey(object, rel)) || draft.has(permKey(object, rel))
          );
          if (relations.length === 0) return null;
          const held = relations.filter((rel) => draft.has(permKey(object, rel))).length;
          const dirty = relations.some(
            (rel) => draft.has(permKey(object, rel)) !== saved.has(permKey(object, rel))
          );
          return (
            <Col key={id} xs={24} md={12}>
              <Card
                size="small"
                title={
                  <Space size={8}>
                    {humanize(id)}
                    {dirty && <Tag color="processing">Unsaved</Tag>}
                  </Space>
                }
                extra={
                  <Text type="secondary" className="tuple-count">
                    {held}/{relations.length}
                  </Text>
                }
              >
                <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                  {relations.map((rel) => {
                    const key = permKey(object, rel);
                    const locked = isEveryone && !supported.wildcard.includes(rel);
                    return (
                      <Checkbox
                        key={key}
                        checked={draft.has(key)}
                        disabled={locked || apply.isPending}
                        onChange={() => onToggle(key)}
                      >
                        <Space size={6}>
                          {humanize(rel)}
                          <Text type="secondary" code style={{ fontSize: 12 }}>
                            {rel}
                          </Text>
                          {locked && (
                            <Tooltip title="Not allowed for everyone (user:*) by the model">
                              <InfoCircleOutlined />
                            </Tooltip>
                          )}
                        </Space>
                      </Checkbox>
                    );
                  })}
                </Space>
              </Card>
            </Col>
          );
        })}
      </Row>

      {pending > 0 && (
        <Card
          size="small"
          style={{ position: 'sticky', bottom: 16 }}
          styles={{
            body: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
          }}
        >
          <Text className="tuple-count">{pending} unsaved changes</Text>
          <Space>
            <Button onClick={onReset} disabled={apply.isPending}>
              Reset
            </Button>
            <Button type="primary" onClick={() => setConfirming(true)}>
              Review and save
            </Button>
          </Space>
        </Card>
      )}

      <Modal
        open={confirming}
        title={`Save permissions for ${isEveryone ? 'everyone' : roleCode}`}
        okText="Save"
        confirmLoading={apply.isPending}
        onOk={save}
        onCancel={() => setConfirming(false)}
      >
        <Space orientation="vertical" size={8}>
          {diff.added.length > 0 && <Text strong>Added</Text>}
          <Space wrap size={[4, 4]}>
            {diff.added.map((k) => (
              <Tag key={k} color="success">
                {moduleId(splitPermKey(k).object)}: {splitPermKey(k).relation}
              </Tag>
            ))}
          </Space>
          {diff.removed.length > 0 && <Text strong>Removed</Text>}
          <Space wrap size={[4, 4]}>
            {diff.removed.map((k) => (
              <Tag key={k} color="error">
                {moduleId(splitPermKey(k).object)}: {splitPermKey(k).relation}
              </Tag>
            ))}
          </Space>
          <Text type="secondary">Applied in one request when it has up to 100 tuples.</Text>
        </Space>
      </Modal>
    </Space>
  );
}
