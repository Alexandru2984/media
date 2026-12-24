//! Live hints for signed-in clients. A signal only says which private view
//! changed; the client re-reads it through the normal authorized endpoint, so
//! no content or identifier ever travels through the stream.
use axum::{
    extract::State,
    http::{HeaderMap, HeaderName, HeaderValue, StatusCode},
    response::{
        sse::{Event, Sse},
        IntoResponse, Response,
    },
};
use sqlx::MySqlPool;
use std::{
    collections::HashMap,
    convert::Infallible,
    sync::{LazyLock, Mutex, MutexGuard},
    time::Duration,
};
use tokio::sync::{broadcast, watch};

use crate::auth::get_authenticated_session;

const MAXIMUM_STREAMS_PER_ACCOUNT: usize = 6;
const MAXIMUM_STREAMS: usize = 2_000;
const CHANNEL_CAPACITY: usize = 16;
// Shorter than the 30-second proxy read timeout, and the longest time a revoked
// session can keep receiving hints.
const HEARTBEAT: Duration = Duration::from_secs(20);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Signal {
    Messages,
    Notifications,
}

impl Signal {
    fn as_str(self) -> &'static str {
        match self {
            Self::Messages => "messages",
            Self::Notifications => "notifications",
        }
    }
}

static CHANNELS: LazyLock<Mutex<HashMap<String, broadcast::Sender<Signal>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static SHUTDOWN: LazyLock<watch::Sender<bool>> = LazyLock::new(|| watch::channel(false).0);

fn channels() -> MutexGuard<'static, HashMap<String, broadcast::Sender<Signal>>> {
    CHANNELS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Call only after the change is committed, otherwise the client can re-read
/// the previous state and miss the update.
pub(crate) fn publish(user_id: &str, signal: Signal) {
    if let Some(sender) = channels().get(user_id) {
        let _ = sender.send(signal);
    }
}

/// Ends open streams so graceful shutdown can drain.
pub(crate) fn close_all() {
    SHUTDOWN.send_replace(true);
}

struct Subscription {
    user_id: String,
    receiver: Option<broadcast::Receiver<Signal>>,
}

impl Subscription {
    fn open(user_id: &str) -> Result<Self, StatusCode> {
        let mut channels = channels();
        let total: usize = channels
            .values()
            .map(broadcast::Sender::receiver_count)
            .sum();
        if total >= MAXIMUM_STREAMS {
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        }
        let sender = channels
            .entry(user_id.to_owned())
            .or_insert_with(|| broadcast::channel(CHANNEL_CAPACITY).0);
        if sender.receiver_count() >= MAXIMUM_STREAMS_PER_ACCOUNT {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        Ok(Self {
            user_id: user_id.to_owned(),
            receiver: Some(sender.subscribe()),
        })
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let mut channels = channels();
        self.receiver.take();
        if channels
            .get(&self.user_id)
            .is_some_and(|sender| sender.receiver_count() == 0)
        {
            channels.remove(&self.user_id);
        }
    }
}

pub async fn stream(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let session = get_authenticated_session(&pool, &headers).await?;
    let subscription = Subscription::open(&session.user_id)?;
    let shutdown = SHUTDOWN.subscribe();

    let events = futures_util::stream::unfold(
        (subscription, shutdown, pool, headers, true),
        |(mut subscription, mut shutdown, pool, headers, first)| async move {
            if first {
                let event = Event::default().event("ready").data("1");
                return Some((
                    Ok::<_, Infallible>(event),
                    (subscription, shutdown, pool, headers, false),
                ));
            }
            if *shutdown.borrow() {
                return None;
            }
            let receiver = subscription.receiver.as_mut()?;
            let event = tokio::select! {
                _ = shutdown.changed() => return None,
                received = receiver.recv() => match received {
                    Ok(signal) => Event::default().event(signal.as_str()).data("1"),
                    // Hints are idempotent: ask the client to refresh everything.
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        Event::default().event("ready").data("1")
                    }
                    Err(broadcast::error::RecvError::Closed) => return None,
                },
                () = tokio::time::sleep(HEARTBEAT) => {
                    get_authenticated_session(&pool, &headers).await.ok()?;
                    Event::default().comment("keep-alive")
                }
            };
            Some((Ok(event), (subscription, shutdown, pool, headers, false)))
        },
    );

    let mut response = Sse::new(events).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::{channels, publish, Signal, Subscription, MAXIMUM_STREAMS_PER_ACCOUNT};
    use axum::http::StatusCode;

    #[test]
    fn signals_reach_only_the_addressed_account_and_channels_are_released() {
        let mut first = Subscription::open("events-first").unwrap();
        let mut second = Subscription::open("events-second").unwrap();
        publish("events-first", Signal::Messages);
        assert_eq!(
            first.receiver.as_mut().unwrap().try_recv().unwrap(),
            Signal::Messages
        );
        assert!(second.receiver.as_mut().unwrap().try_recv().is_err());
        drop(first);
        assert!(!channels().contains_key("events-first"));
        publish("events-first", Signal::Notifications);
    }

    #[test]
    fn streams_are_capped_per_account() {
        let open: Vec<_> = (0..MAXIMUM_STREAMS_PER_ACCOUNT)
            .map(|_| Subscription::open("events-capped").unwrap())
            .collect();
        assert_eq!(
            Subscription::open("events-capped").err(),
            Some(StatusCode::TOO_MANY_REQUESTS)
        );
        drop(open);
        assert!(Subscription::open("events-capped").is_ok());
    }
}
