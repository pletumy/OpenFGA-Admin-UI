import { type DirectoryUser, useUserSearch, uuidOfSubject } from '@api/directory';
import { Select, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { UserIdentity } from './UserCell';

const { Text } = Typography;

interface UserPickerProps {
  /** `user:<uuid>` values. */
  value: string[];
  onChange: (value: string[]) => void;
  /** `user:<uuid>` -> role code held in OpenFGA; those users are flagged in the list. */
  roleOf?: Map<string, string>;
  /** Role being edited: its own members are not flagged. */
  currentRole?: string;
}

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Remote search by name or email. A pasted UUID is also accepted for users not in the DB. */
export function UserPicker({ value, onChange, roleOf, currentRole }: UserPickerProps) {
  const [text, setText] = useState('');
  const [known, setKnown] = useState<Map<string, DirectoryUser>>(new Map());
  const q = useDebounced(text);
  const { data: results, isFetching, isError } = useUserSearch(q);
  const pastedId = uuidOfSubject(text.trim());

  const subjectOf = (u: DirectoryUser) => `user:${u.user_id.toLowerCase()}`;
  const options = new Map<string, { value: string; label: string; user?: DirectoryUser }>();
  for (const subject of value) {
    const user = known.get(subject);
    options.set(subject, { value: subject, label: user?.full_name ?? subject, user });
  }
  for (const user of results ?? []) {
    options.set(subjectOf(user), { value: subjectOf(user), label: user.full_name, user });
  }
  if (pastedId && !options.has(`user:${pastedId}`)) {
    options.set(`user:${pastedId}`, { value: `user:${pastedId}`, label: `user:${pastedId}` });
  }

  return (
    <Select
      mode="multiple"
      showSearch
      allowClear
      value={value}
      searchValue={text}
      onSearch={setText}
      filterOption={false}
      loading={isFetching}
      aria-label="Search users by name or email"
      placeholder="Search by name or email, or paste a user id"
      style={{ width: '100%' }}
      options={[...options.values()]}
      notFoundContent={
        isError ? (
          <Text type="secondary">Không tải được thông tin user. Paste a user id instead</Text>
        ) : q.trim().length < 2 ? (
          <Text type="secondary">Type at least 2 characters</Text>
        ) : isFetching ? null : (
          <Text type="secondary">No user matches</Text>
        )
      }
      onChange={(next: string[]) => {
        setKnown((prev) => {
          const map = new Map(prev);
          for (const u of results ?? []) map.set(subjectOf(u), u);
          return map;
        });
        onChange(next);
        setText('');
      }}
      optionRender={(option) => {
        const { user } = option.data as { user?: DirectoryUser };
        if (!user) return <Text code>{option.value}</Text>;
        const role = roleOf?.get(subjectOf(user));
        return (
          <UserIdentity
            user={user}
            extra={
              role && role !== currentRole ? (
                <Tag style={{ marginInlineStart: 'auto' }} variant="filled" color="warning">
                  has {role}
                </Tag>
              ) : null
            }
          />
        );
      }}
    />
  );
}
