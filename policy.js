// In-app legal pages. DRAFT text: a solicitor must review all of it before launch (see MILESTONES.md, M12).
// the date of the wording people accept. Change it (and terms_version() in the database) when the terms change
const TERMS_VERSION = '2026-12-07';
const POLICY = {
  rules: {
    title: 'Community rules',
    intro: 'These rules keep SNITCH safe. Breaking them can get your posts removed and your account banned.',
    parts: [
      ['Film only where you may', 'Public places are fine. Ask first in private places that are open to the public. Never film where people expect privacy. The map key explains this in full.'],
      ['Footage stays private', 'Footage is never shown on the map. It is shared privately, directly between the two people involved. Do not repost or forward footage you have been sent.'],
      ['Never name or identify people', 'Do not post or share names, home addresses, number plates, social media accounts or faces of anyone you suspect of anything. Doing this gets you banned. Take it to the police.'],
      ['Police first for crimes', 'If footage shows a crime, report it to the police first. You will need the crime reference number before the footage is shared. We do this so the police can always get access to it. Never enter a false, invented or borrowed reference number: it breaks the terms and gets you banned. We cannot check numbers, so you are fully responsible for what you enter and what you share.'],
      ['Doorbell and home cameras', 'Make sure all doorbell footage you share complies with the terms and conditions of the product used to capture it. Only share your own property and the street in front of it.'],
      ['No targeting', 'Following, watching or repeatedly filming one person is harassment. If someone asks you to stop, stop.'],
      ['Live streams', 'A moderator has to approve your account before you can go live. Streams are limited to 5 viewers and 10 minutes, and viewers see them a few seconds late. Moderators and the people watching can report a stream, and a moderator can end it at any time. Do not stream anywhere you are not allowed to film, and do not record or repost someone else’s stream.'],
      ['Reports and bans', 'Use the report button on anything that breaks these rules. Moderators review reports and can warn you, remove what you posted or ban your account. You can appeal a warning or ban from Account notices.'],
      ['Limits', 'To stop spam there are limits, such as 10 posts a day and 20 replies an hour.'],
      ['Age', 'You must be 18 or over to use SNITCH.']
    ]
  },
  privacy: {
    title: 'Privacy notice',
    intro: 'This is how SNITCH handles your data. If you look around as a guest, what you do stays in your browser. The map itself is provided by Google.',
    parts: [
      ['What we collect', 'Your email address, the posts you create (title, category, time, approximate location and any crime reference number), messages between you and other users, reports made about you or by you, and when you accepted the rules and Terms of use.'],
      ['Alerts', 'If you set an alert area we keep its name, its centre (rounded to about 100 m) and its radius. Nobody else can see your areas, and the person asking for footage is not told who was alerted. If you ask for texts we keep your mobile number, after checking it with a code. Alert emails and texts are sent by Brevo, which receives your email address or number and the message: the kind of incident, when it happened, the name you gave the area and a link. It never includes what the poster wrote. A list of your alerts is kept for 30 days. You can turn each kind off in Account, Alerts, or with the link in an email. If you turn on notifications we keep a delivery address that your browser gives us for that device, until you turn them off or sign out. They are delivered, encrypted, by the browser maker’s service (Apple, Google, Mozilla or Microsoft).'],
      ['Feedback', 'What you send under Feedback and help is read by moderators, who can see your email address so they can reply. It is kept for 12 months.'],
      ['Pilot figures', 'To judge whether SNITCH is working we count how many requests get a reply and how quickly. These counts hold no names or accounts. We use no analytics or tracking service.'],
      ['What we do not collect', 'Footage. Videos and photos are sent directly from one person to another and are not stored on our servers. We do not sell your data.'],
      ['How footage is sent', 'Footage goes straight from one device to the other, encrypted on the way, only after the person receiving it agrees. A direct connection can show each of you the other’s internet (IP) address, and a public connection service (run by Cloudflare) sees it while the two devices find each other. If a direct connection fails and a backup relay is needed, the encrypted data passes through a relay run by Metered, which cannot read the footage but does see both internet addresses. We keep a record that footage was offered: when, whether it was a photo or video, its size, whether it shows a crime and any crime reference number given. The record stays with the conversation.'],
      ['Live streams', 'A live stream goes from the streamer’s device to each viewer and is not recorded or stored by SNITCH. When the backup relay is set up, streams pass through it (run by Metered), encrypted, so streamers and viewers do not see each other’s internet (IP) address. We keep a stream’s title, approximate location and times, and who joined it, for 30 days, or as long as a report about it is kept.'],
      ['Location', 'Your posts are placed on the map using an approximate location. Exact locations are not shown to other people. If you post along a street, the stretch you trace (50 to 500 m) and any name you give it are stored and shown. If you allow it, your browser tells SNITCH where you are so the map can open on your area. We do not save that location. A new post is placed where the map is centred.'],
      ['On your device', 'Your browser keeps your settings, your sign-in and a copy of the app’s own pages, so it opens quickly and without a connection. Footage is never part of that copy.'],
      ['Why we use it', 'To run your account, show posts, match people, keep the service safe and meet our legal duties. Our legal bases are providing the service you asked for, our legitimate interest in keeping people safe, and legal obligations.'],
      ['Moderation', 'Post titles and first replies are checked automatically for things that look like names, number plates, addresses or accounts, and flagged to a moderator. Moderators see what is reported or flagged, and can read a conversation only when someone in it reports it. What moderators do is recorded in a log.'],
      ['Crime reference numbers', 'We keep these with the post so the police can be pointed to the right report. We do not check or store details of the crime itself.'],
      ['Who sees your data', 'Other users see your posts and display name. Moderators see reports. Our service providers host the app for us. We share data with the police only where the law requires it or where it is needed to prevent serious harm.'],
      ['How long we keep it', 'Posts leave the map when they are marked done or after 30 days, and are deleted with their conversations a year later. Reports are kept for 12 months. Warnings and the moderators’ log are kept for 24 months.'],
      ['Deleting your account', 'You can delete it at any time in Account, then Your data. Your sign-in, posts, conversations and messages are removed. Reports and the moderators’ log are kept as above. If the account is banned, has warnings or has an open report about it, we keep a scrambled copy of the email address, with any warnings, for up to 24 months, so that signing up again with that address does not clear them. A reported conversation is copied into the report before it is deleted. For every deleted account we also keep the scrambled address beside its recent activity counts for about two days, so daily limits cannot be reset.'],
      ['Your rights', 'You can download your data in Account, then Your data. You can ask to see, correct, export or delete your data, and object to how we use it. You can complain to the Information Commissioner’s Office (ico.org.uk).'],
      ['Contact', 'A support address will be added here before launch.']
    ]
  },
  storage: {
    title: 'Cookies and storage',
    intro: 'SNITCH sets no cookies of its own, and has no advertising or analytics. It does keep a few things in your browser so that it works.',
    parts: [
      ['Your settings', 'Map options, saved bubbles and the sample wallet. Kept until you clear them.'],
      ['Rules and terms accepted', 'A note that you have accepted the rules and Terms of use. Forgotten when you close the browser. If you have an account, we also record the date with it.'],
      ['Your sign-in', 'If you sign in, a token that keeps you signed in until you sign out.'],
      ['Links you opened', 'If you open a link to a request or an invite before signing in, it is remembered so it still works afterwards.'],
      ['An alert area chosen before signing in', 'The place and distance, kept for up to a week so that they can be saved to your account when you sign in.'],
      ['Offline copy', 'A copy of the app’s own pages and pictures, so it opens quickly and without a connection. No messages, footage or map data.'],
      ['Other companies', 'Your browser fetches the map from Google Maps, fonts from Google Fonts and, when accounts are on, a code library from jsDelivr. Public transport routes come from Transport for London when you turn them on. Each of them sees your internet (IP) address, and Google may store its own data under its privacy policy. Footage and live streams use the services named in the privacy notice.'],
      ['Clearing it', 'Account, then Your data, then Clear this browser. Or clear this site’s data in your browser settings.']
    ]
  },
  terms: {
    title: 'Terms of use',
    intro: 'Draft terms. By using SNITCH you agree to these and to the community rules.',
    parts: [
      ['Who can use it', 'You must be 18 or over and be allowed to share what you share.'],
      ['What you share', 'You are responsible for the footage you share and for having the right to share it. Doorbell and camera footage must comply with the terms and conditions of the product used to capture it.'],
      ['What we do', 'SNITCH connects people. We do not review, store or check the footage that passes between users, and we are not responsible for what users share with each other.'],
      ['Crimes', 'Report crimes to the police first. For footage of a crime we ask for a crime reference number before the footage is shared. Asking for a number does not mean we have checked it, and entering one does not replace giving the footage to the police.'],
      ['Fake crime reference numbers', 'Entering a false, invented or borrowed crime reference number, or one that belongs to a different incident, is against these terms. It will get your account banned and may be a criminal offence. SNITCH cannot verify any crime reference number and does not claim to.'],
      ['Footage of a crime is your responsibility', 'If you share footage of a crime, as its owner or as the person sending it, you are fully responsible for the decision to share it and for everything that follows. That includes any legal issue caused by not giving the footage to the police, by entering a false or wrong crime reference number so that it can be shared, or by sharing something that affects an investigation, a trial or another person.'],
      ['SNITCH accepts no responsibility for this', 'To the fullest extent the law allows, SNITCH accepts no responsibility or liability whatsoever for any claim, loss, prosecution, penalty or other consequence that comes from footage of a crime being shared without being given to the police, or from a false or wrong crime reference number. If a claim is brought against SNITCH because you did either of those things, you agree to cover the reasonable losses and costs it causes.'],
      ['Rules', 'You must follow the community rules. Naming or identifying people is a banning offence.'],
      ['Removing content and accounts', 'We can remove posts and ban accounts that break the rules or put people at risk, with or without notice.'],
      ['Tips and rewards', 'Tips are not live. Anything you see about money in the app is a preview.'],
      ['Liability and law', 'We provide SNITCH as it is. Nothing in these terms limits liability for death or personal injury caused by negligence, for fraud, or for anything else the law does not allow to be limited, and your legal rights as a consumer are not affected. These terms are governed by the law of England and Wales.']
    ]
  }
};
const CRIME_SWEAR = 'This reference number is genuine and the police gave it for this incident. I know a fake one breaks the terms, SNITCH cannot check it, and I am fully responsible for any legal consequences. As far as the law allows, SNITCH accepts no responsibility.';
