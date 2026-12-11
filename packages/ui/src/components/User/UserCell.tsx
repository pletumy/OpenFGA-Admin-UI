import { ExclamationCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { type DirectoryUser, useDirectoryUser, uuidOfSubject } from '@api/directory';
import { Skeleton, Tag, Tooltip, Typography, theme } from 'antd';

const { Text } = Typography;

const NOT_IN_DB = 'Không có trong app DB';
const DIRECTORY_DOWN = 'Không tải được thông tin user';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';

function Avatar({ text, muted }: { text: string; muted?: boolean }) {
  const { token } = theme.useToken();
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 28,
        height: 28,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        fontSize: 11,
        fontWeight: 600,
        background: muted ? token.colorFillTertiary : token.colorPrimaryBg,
        color: muted ? token.colorTextTertiary : token.colorPrimaryText,
      }}
    >
      {text}
    </span>
  );
}

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 };
const stack: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  lineHeight: 1.35,
};

function Uuid({ id }: { id: string }) {
  return (
    <Text
      type="secondary"
      copyable={{ text: id, tooltips: ['Copy user id', 'Copied'] }}
      style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11 }}
      title={id}
    >
      {id.slice(0, 8)}
    </Text>
  );
}

/** Presentational part, also used by the picker options. */
export function UserIdentity({ user, extra }: { user: DirectoryUser; extra?: React.ReactNode }) {
  const inactive = user.user_status !== 'active';
  return (
    <span style={row}>
      <Avatar text={initials(user.full_name)} muted={inactive} />
      <span style={stack}>
        <Text ellipsis style={{ fontWeight: 500 }} title={user.full_name}>
          {user.full_name}
          {inactive && (
            <Tag
              style={{ marginInlineStart: 6 }}
              variant="filled"
              icon={<ExclamationCircleOutlined />}
            >
              {user.user_status}
            </Tag>
          )}
        </Text>
        <Text type="secondary" ellipsis style={{ fontSize: 12 }} title={user.email}>
          {user.email}
        </Text>
      </span>
      {extra}
    </span>
  );
}

/** Shows who a `user:<uuid>` is. Falls back to the raw id, never to an empty cell. */
export function UserCell({ subject }: { subject: string }) {
  const id = uuidOfSubject(subject);
  const { data, isLoading, isError } = useDirectoryUser(subject);

  if (!id) return <Text code>{subject}</Text>;
  if (isLoading) return <Skeleton.Input active size="small" style={{ width: 180, minWidth: 0 }} />;

  if (isError) {
    return (
      <span style={row}>
        <Avatar text="?" muted />
        <Tooltip title={DIRECTORY_DOWN}>
          <QuestionCircleOutlined aria-label={DIRECTORY_DOWN} />
        </Tooltip>
        <Uuid id={id} />
      </span>
    );
  }
  if (!data) {
    return (
      <span style={row}>
        <Avatar text="?" muted />
        <Tag color="warning" variant="filled" icon={<ExclamationCircleOutlined />}>
          {NOT_IN_DB}
        </Tag>
        <Uuid id={id} />
      </span>
    );
  }
  return (
    <span style={{ ...row, justifyContent: 'space-between', width: '100%' }}>
      <UserIdentity user={data} />
      <Uuid id={id} />
    </span>
  );
}
