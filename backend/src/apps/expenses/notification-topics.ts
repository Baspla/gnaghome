import type { NotificationTopicInput } from '../../platform/notifications/service';

export const EXPENSE_NOTIFICATION_TOPICS: NotificationTopicInput[] = [
    { id: 'expenses.transaction.created.with-me', appId: 'expenses', label: 'Neue Transaktion mit mir', description: 'Wenn eine Transaktion erstellt wird, an der du beteiligt bist.' },
    { id: 'expenses.transaction.created.without-me', appId: 'expenses', label: 'Neue Transaktion ohne mich', description: 'Wenn eine Transaktion erstellt wird, an der du nicht beteiligt bist.' },
    { id: 'expenses.transaction.updated.with-me', appId: 'expenses', label: 'Geänderte Transaktion mit mir', description: 'Wenn eine Transaktion geändert wird, an der du vorher oder nachher beteiligt bist.' },
    { id: 'expenses.transaction.updated.without-me', appId: 'expenses', label: 'Geänderte Transaktion ohne mich', description: 'Wenn eine Transaktion geändert wird, an der du nicht beteiligt bist.' },
    { id: 'expenses.transaction.deleted.with-me', appId: 'expenses', label: 'Gelöschte Transaktion mit mir', description: 'Wenn eine Transaktion gelöscht wird, an der du beteiligt warst.' },
    { id: 'expenses.transaction.deleted.without-me', appId: 'expenses', label: 'Gelöschte Transaktion ohne mich', description: 'Wenn eine Transaktion gelöscht wird, an der du nicht beteiligt warst.' },
];