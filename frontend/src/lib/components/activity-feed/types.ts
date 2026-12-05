export type ActivityPerson = {
    id: string;
    name: string;
    image: string | null;
};

export type Activity = {
    id: string;
    type:
        | "crewnow.image_posted"
        | "profile.updated"
        | "profile.birthday"
        | "callit.prediction.created"
        | "callit.prediction.completed"
        | "expenses.transaction.created"
        | "anilist.list_activity";
    actor: ActivityPerson | null;
    subject: ActivityPerson | null;
    target: { type: string; id: string } | null;
    discussionId: string | null;
    commentCount: number;
    reactionCount: number;
    targetDeleted?: boolean;
    data: {
        changedFields?: Array<"name" | "image">;
        imageFileId?: string;
        taggedUsers?: ActivityPerson[];
        trackerId?: string;
        trackerSymbol?: string;
        trackerName?: string;
        direction?: "UP" | "DOWN";
        successful?: boolean;
        kind?: "EXPENSE" | "INCOME" | "TRANSFER";
        title?: string;
        amountCents?: number;
        payerUserId?: string;
        participantUserIds?: string[];
        actorName?: string;
        people?: Array<ActivityPerson & { deleted: boolean }>;
        activityId?: number;
        activityUrl?: string | null;
        mediaUrl?: string | null;
        status?: string | null;
        progress?: string | null;
        mediaId?: number | null;
        mediaType?: "ANIME" | "MANGA" | null;
        titleEnglish?: string | null;
        titleRomaji?: string | null;
    };
    occurredAt: string;
};

export type ActivityCursor = { occurredAt: string; id: string };