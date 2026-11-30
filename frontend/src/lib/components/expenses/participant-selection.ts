export function participantSelection(
    people: readonly { id: string }[],
    allocations: readonly { userId: string }[] = [],
): Record<string, boolean> {
    const participants = new Set(allocations.map((allocation) => allocation.userId));
    return Object.fromEntries(people.map((person) => [person.id, participants.has(person.id)]));
}