/**
 * Expo Push Notification dispatch helper.
 *
 * Sends real push notifications via the Expo Push API
 * (https://exp.host/--/api/v2/push/send).
 *
 * No SDK required — Deno's native fetch is used directly.
 *
 * Usage:
 *   import { dispatchPushToUser } from '../_shared/expo-push.ts';
 *   await dispatchPushToUser(admin, userId, 'Title', 'Message body', { screen: 'Notifications' });
 *
 * The function:
 *  1. Fetches all active push tokens for the user from push_tokens.
 *  2. Calls the Expo push API in one batched request (up to 100 tokens).
 *  3. Marks DeviceNotRegistered tokens as inactive so stale tokens are
 *     automatically pruned — no manual cleanup needed.
 *  4. Never throws — a failed dispatch is logged but does not surface to callers.
 *
 * Required edge secret:  EXPO_ACCESS_TOKEN  (optional but recommended for
 * enhanced mode — omit for unauthenticated tier-1 delivery which works fine
 * for < 1000 notifications/second).
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// EXPO_RECEIPTS_URL kept for future receipt polling implementation
// const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const MAX_BATCH_SIZE = 100;

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  badge?: number;
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
}

interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: string | null;
  badge?: number;
  priority?: string;
  channelId?: string;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

// Minimal Supabase admin client interface we depend on.
type SupabaseAdmin = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        eq: (col: string, val: unknown) => Promise<{ data: unknown[]; error: unknown }>;
      };
    };
    update: (patch: Record<string, unknown>) => {
      in: (col: string, vals: unknown[]) => Promise<{ error: unknown }>;
    };
  };
};

/**
 * Dispatch a push notification to every active device registered for a user.
 * Fire-and-forget safe: errors are logged, never re-thrown.
 */
export async function dispatchPushToUser (
  admin: SupabaseAdmin,
  userId: string,
  payload: PushPayload,
): Promise<void> {
  try {
    // 1. Fetch active tokens for this user.
    const { data: tokenRows, error: tokenErr } = await ( admin
      .from( 'push_tokens' )
      .select( 'id, token, platform' )
      .eq( 'user_id', userId )
      .eq( 'is_active', true ) as unknown as Promise<{ data: Array<{ id: string; token: string; platform: string }> | null; error: unknown }> );

    if ( tokenErr ) {
      console.warn( '[expo-push] token fetch failed', { userId: userId.slice( 0, 8 ) } );
      return;
    }
    if ( !tokenRows || tokenRows.length === 0 ) {return;}

    // 2. Build Expo messages — only use ExponentPushToken format.
    const validTokens = tokenRows.filter( ( row ) => row.token.startsWith( 'ExponentPushToken[' ) );
    if ( validTokens.length === 0 ) {return;}

    const accessToken = Deno.env.get( 'EXPO_ACCESS_TOKEN' );
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip, deflate',
    };
    if ( accessToken ) {
      headers[ 'Authorization' ] = `Bearer ${ accessToken }`;
    }

    // 3. Send in batches of MAX_BATCH_SIZE.
    const staleTokenIds: string[] = [];

    for ( let i = 0; i < validTokens.length; i += MAX_BATCH_SIZE ) {
      const batch = validTokens.slice( i, i + MAX_BATCH_SIZE );
      const messages: ExpoMessage[] = batch.map( ( row ) => ( {
        to: row.token,
        title: payload.title,
        body: payload.body,
        data: payload.data ?? {},
        sound: payload.sound ?? 'default',
        badge: payload.badge ?? 1,
        priority: payload.priority ?? 'high',
        channelId: payload.channelId ?? 'default',
      } ) );

      let tickets: ExpoTicket[] = [];
      try {
        const res = await fetch( EXPO_PUSH_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify( messages ),
        } );
        if ( res.ok ) {
          const json = await res.json() as { data: ExpoTicket[] };
          tickets = json.data ?? [];
        } else {
          const text = await res.text().catch( () => '' );
          console.warn( '[expo-push] API error', { status: res.status, body: text.slice( 0, 200 ) } );
        }
      } catch ( fetchErr ) {
        console.warn( '[expo-push] fetch failed', { message: ( fetchErr as Error ).message } );
        continue;
      }

      // 4. Collect stale / invalid tokens from ticket errors.
      tickets.forEach( ( ticket, idx ) => {
        if ( ticket.status === 'error' &&
          ( ticket.details?.error === 'DeviceNotRegistered' ||
            ticket.message?.includes( 'InvalidCredentials' ) ) ) {
          const tokenId = batch[ idx ]?.id;
          if ( tokenId ) {staleTokenIds.push( tokenId );}
        }
      } );
    }

    // 5. Deactivate stale tokens.
    if ( staleTokenIds.length > 0 ) {
      await ( admin
        .from( 'push_tokens' )
        .update( { is_active: false, updated_at: new Date().toISOString() } )
        .in( 'id', staleTokenIds ) as unknown as Promise<{ error: unknown }> )
        .catch( ( err: unknown ) => {
          console.warn( '[expo-push] deactivate stale failed', { err } );
        } );
    }
  } catch ( err ) {
    // Top-level guard: a push failure must never break the calling handler.
    console.warn( '[expo-push] unexpected error', { message: ( err as Error ).message } );
  }
}
