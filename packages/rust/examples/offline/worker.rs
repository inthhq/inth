use inth::{Category, Choice, Client, Error, ExternalId, Scope};

// Queue the account and the originating property. A saved grant can go stale.
pub struct Event {
    pub id: &'static str,
    pub account: ExternalId,
    pub property: String,
}

pub async fn process(
    client: &Client,
    event: &Event,
    record: impl FnOnce(&Event),
) -> Result<Choice, Error> {
    let scope = Scope::property(&event.property)?;
    let consent = client.check_consent(&event.account, scope).await?;
    let choice = consent.category(Category::Analytics);
    if choice == Choice::Granted {
        record(event);
    }
    Ok(choice)
}
