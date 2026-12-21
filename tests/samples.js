// Sample job-list text in the shapes the app has to read. Customers are made up; places are public.
module.exports = {
  // Live Text from a list screenshot: label on one line, value on the next.
  liveText: `8 PROJECTS
APPL - DISHWASHERS
Type
Install
Status
Scheduled
Store #
740
Client Name
ANA RIVERA
Home Phone
(727) 555-0141
Mobile Phone
(727) 555-0199
Day Of Week
Tuesday
Windows
8AM-12PM
Notes For The Installer
Customer asked for a call 30 minutes out
Installation Address
600 2ND AVE NE, SAINT P...
APPL - ELEC COOKING
Type
Install
Status
Left Message
Store #
740
Client Name
DANIEL OKAFOR
Home Phone
727-555-0187
Day Of Week
Tuesday
Windows
9AM-12PM
Installation Address
1825 4TH ST N, SAINT PETERSBURG, FL 33704`,
  // Live Text where a screenshot's labels came out as one column and values as another.
  columns: `APPL - DISHWASHERS
Status
Store #
Client Name
Scheduled
1190
PAUL BAPTISTE
Home Phone
Day Of Week
Windows
(727) 555-0163
Wednesday
11AM-3PM
Installation Address
5500 SHORE BLVD S APT...
GULFPORT, FL 33707`,
  // Copied straight from the app: "Label: value" lines.
  inline: `3 Projects
APPL - DISHWASHERS
Status: Scheduled
Store #: 740
Client Name: MARIA LINDQVIST
Home Phone: (727) 555-0122 x12
Day Of Week: Tuesday
Windows: 10:00 AM - 1:00 PM
Installation Address: 1 TROPICANA DR, ST. PETERSBURG, FL 33705
APPL - ELEC COOKING
Status: Scheduled
Store #: 740
Client Name: MARIA LINDQVIST
Home Phone: (727) 555-0122 x12
Day Of Week: Tuesday
Windows: 10:00 AM - 1:00 PM
Installation Address: 1 TROPICANA DR, ST. PETERSBURG, FL 33705
PLUMB - GENERAL
Status: Pending
Store #: 1190
Client Name: KEN TANAKA JR
Mobile Phone: 727.555.0175
Day Of Week: Thursday
Windows: 2-6
Notes For The Installer: Old unit to be hauled away. Gate code 4411...
Installation Address: 101 CENTRAL PARK DR, LARGO, FL 33771`,
  // Detail page of one job with its project items.
  details: `APPL - DISHWASHERS
Client Name
ANA RIVERA
Installation Address
600 2ND AVE NE, ST PETERSBURG, FL 33701
Project Items
DISHWASHER INSTALL KIT
HAUL AWAY - APPLIANCE`,
  // Duplicate job from overlapping screenshots.
  overlap: `APPL - DISHWASHERS
Client Name
ANA RIVERA
Windows
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT P...
APPL - DISHWASHERS
Client Name
ANA RIVERA
Home Phone
(727) 555-0141
Windows
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT PETERSBURG, FL 33701`
,
  // Screenshot text from other card designs (as OCR reads them): three jobs each.
  valuesOnly: `3 PROJECTS
Install
Scheduled
740
ANA RIVERA
(727) 555-0141
Friday
8AM-12PM
600 2ND AVE NE, SAINT PETERSBURG, FL 33701
Install
Left Message
1190
DANIEL OKAFOR
(727) 555-0187
Friday
10AM-2PM
2400 9TH ST N, SAINT PETERSBURG, FL 33704
Install
Scheduled
740
KEN TANAKA
(727) 555-0175
Friday
2PM-6PM
101 CENTRAL PARK DR, LARGO, FL 33771`,
  nameTitle: `3 PROJECTS
ANA RIVERA
Type
Install
Status
Scheduled
Store #
740
Home Phone
(727) 555-0141
Day Of Week
Friday
Windows
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT PETERSBURG, FL 33701
DANIEL OKAFOR
Type
Install
Status
Left Message
Store #
1190
Home Phone
(727) 555-0187
Day Of Week
Friday
Windows
10AM-2PM
Installation Address
2400 9TH ST N, SAINT PETERSBURG, FL 33704
KEN TANAKA
Type
Install
Status
Scheduled
Store #
740
Home Phone
(727) 555-0175
Day Of Week
Friday
Windows
2PM-6PM
Installation Address
101 CENTRAL PARK DR, LARGO, FL 33771`,
  grid: `3 PROJECTS
APPL - DISHWASHERS
Type Status
Install Scheduled
Store # Client Name
740 ANA RIVERA
Home Phone Day Of Week
(727) 555-0141 Friday
Windows
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT PETERSBURG, FL 33701
APPL - ELEC COOKING
Type Status
Install Left Message
Store # Client Name
1190 DANIEL OKAFOR
Home Phone Day Of Week
(727) 555-0187 Friday
Windows
10AM-2PM
Installation Address
2400 9TH ST N, SAINT PETERSBURG, FL 33704
APPL - WASHERS
Type Status
Install Scheduled
Store # Client Name
740 KEN TANAKA
Home Phone Day Of Week
(727) 555-0175 Friday
Windows
2PM-6PM
Installation Address
101 CENTRAL PARK DR, LARGO, FL 33771`,
  rows: `3 PROJECTS
Type Install
Status Scheduled
Store # 740
Client Name ANA RIVERA
Home Phone (727) 555-0141
Day Of Week Friday
Windows 8AM-12PM
Installation 600 2ND AVE NE, SAINT PETERSBURG, FL 33701
Address
Type Install
Status Left Message
Store # 1190
Client Name DANIEL OKAFOR
Home Phone (727) 555-0187
Day Of Week Friday
Windows 10AM-2PM
Installation 2400 9TH ST N, SAINT PETERSBURG, FL 33704
Address
Type Install
Status Scheduled
Store # 740
Client Name KEN TANAKA
Home Phone (727) 555-0175
Day Of Week Friday
Windows 2PM-6PM
Installation 101 CENTRAL PARK DR, LARGO, FL 33771
Address`,
  icons: `3 PROJECTS
+ APPL - DISHWASHERS >
Type
Install
Status
Scheduled
Store #
740
Client Name
ANA RIVERA
Home Phone
(727) 555-0141
Day Of Week
Friday
Windows
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT PETERSBURG, FL 33701
+ APPL - ELEC COOKING >
Type
Install
Status
Left Message
Store #
1190
Client Name
DANIEL OKAFOR
Home Phone
(727) 555-0187
Day Of Week
Friday
Windows
10AM-2PM
Installation Address
2400 9TH ST N, SAINT PETERSBURG, FL 33704
+ APPL - WASHERS >
Type
Install
Status
Scheduled
Store #
740
Client Name
KEN TANAKA
Home Phone
(727) 555-0175
Day Of Week
Friday
Windows
2PM-6PM
Installation Address
101 CENTRAL PARK DR, LARGO, FL 33771`
};
