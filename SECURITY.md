# Security policy

Vell is in beta. Fixes go to the `main` branch, so update before you report a problem.

## Report a problem

Please do not describe a security problem in a public issue. Open the repository’s **Security** tab and choose **Report a vulnerability**. If that button is missing, open an issue that only asks for a private contact, without any details.

Include the Vell version, your system, the steps and what someone could do with the problem. Leave out real API keys, passwords and private code.

## What to know

- Agents run with your user account. They can read files, run commands and use the network within the access you give them.
- API keys that you save in Vell are stored in its state folder, by default `~/.local/state/blood-workspace-2`. Keep copies of that folder private.
- Remote control is off by default and listens on `127.0.0.1` only. Use a private HTTPS tunnel for other devices and keep it off the public internet.
- Vell masks credentials it recognizes, but it can miss some. Keep them out of prompts and out of files that agents can read.
