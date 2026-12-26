// Prints a link for choosing a new password. For an owner who can no longer sign in.
import { inviteUrl } from './app.ts'
import { cleanEmail, createLink, listMembers } from './auth.ts'
import { openDataDb, publicUrl } from './config.ts'

const db = openDataDb()
const member = listMembers(db).find((m) => m.email === cleanEmail(process.argv[2] ?? '') && !m.disabled)
if (!member) {
  console.error('Give the email address of a member who has access: npm run reset-link -- name@example.com')
  process.exit(1)
}
console.log(inviteUrl(publicUrl, createLink(db, 'reset', member.name, member.id)))
