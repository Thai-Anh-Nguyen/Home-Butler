/**
 * Name matching for commands (architecture §3.1). Pure.
 * "Trương Phong", "truong  phong" and "TRUONG PHONG" all normalize to "truong phong".
 */
export function normalizeName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** All normalized names a member answers to: nickname + Manager-set mention names. */
export function namesOf(member: { nickname: string; mentionNames: string[] }): string[] {
  return [member.nickname, ...member.mentionNames].map(normalizeName).filter((n) => n !== "");
}

/** Members whose names match `text` exactly (after normalizing). */
export function matchMembers<M extends { nickname: string; mentionNames: string[] }>(text: string, members: M[]): M[] {
  const wanted = normalizeName(text);
  return members.filter((m) => namesOf(m).includes(wanted));
}
