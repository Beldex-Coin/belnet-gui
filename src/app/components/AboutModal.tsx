import React from 'react';
import { shell } from 'electron';
import { useSelector } from 'react-redux';
import styled, { useTheme } from 'styled-components';
import { closeAbout, selectAboutOpen } from '../../features/uiStatusSlice';
import { useAppDispatch } from '../hooks';
import { BackArrow } from './SettingsScreen';

/**
 * The About BelNet screen. Opened from the Settings screen and, like it, fills
 * the window below the title bar; rendered at the app root so it sits above
 * Settings, which it returns to when closed.
 */

/* Same placement as the Settings and Change Node screens: just below the
   title bar, which stays usable (drag, minimise, close) above the overlay. */
const TITLE_BAR_OFFSET_PX = 46;

const Screen = styled.div`
  position: fixed;
  top: ${TITLE_BAR_OFFSET_PX}px;
  left: 0;
  right: 0;
  bottom: 0;
  /* above the Settings screen it is opened from */
  z-index: 60;
  display: flex;
  flex-direction: column;
  background: ${(props) => props.theme.modalBg};
  animation: aboutSlideUp 180ms ease-out;

  @keyframes aboutSlideUp {
    from {
      transform: translateY(14px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 20px 12px;
  flex-shrink: 0;
`;

const BackButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  border-radius: 6px;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${(props) => props.theme.activePathColor};
    outline-offset: 1px;
  }
`;

const HeaderTitle = styled.span`
  font-family: 'Poppins', sans-serif;
  font-size: 18px;
  font-weight: 600;
  color: ${(props) => props.theme.appLogContentColor};
`;

const HeaderBelnet = styled.span`
  font-weight: 700;
  color: ${(props) => props.theme.aboutBelnetColor};
`;

const Body = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 25px 25px;
`;

const Para = styled.p`
font-size: 14px;
font-weight: 300;
color: ${(props) => props.theme.streamLabelColor};
font-family: 'Poppins', sans-serif;
letter-spacing: .75px;
line-height: 20px;
`;

const Anchor = styled.a`
color: #2d93f7;
word-break: break-all;
cursor: pointer;
`;
const Heading = styled.h3`
font-size: 14px;
font-weight: 600;
color: ${(props) => props.theme.appLogContentColor};
font-family: 'Poppins', sans-serif;
line-height: 25px;
letter-spacing: .75px;
`;

const ListContainer = styled.ul`
padding-left: 25px;
`;

const List = styled.li`
font-size: 14px;
    font-weight: 300;
    letter-spacing: .75px;
    color: ${(props) => props.theme.streamLabelColor};
    font-family: Poppins, sans-serif;
`;

const ListHeading = styled.span`
font-size: 14px;
font-weight: 600;
color: ${(props) => props.theme.appLogContentColor};
font-family: 'Poppins', sans-serif;
letter-spacing: .75px;
`;
export const AboutModal = (): JSX.Element | null => {
  const isOpen = useSelector(selectAboutOpen);
  const theme = useTheme();
  const dispatch = useAppDispatch();

  const openExternalLink = (path: string) => {
    void shell.openExternal(path);
  };

  React.useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    // Esc goes back to Settings only: caught before the Settings screen's own
    // Esc handler, which would otherwise close Settings as well
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        dispatch(closeAbout());
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, dispatch]);

  if (!isOpen) {
    return null;
  }

  return (
    <Screen role="dialog" aria-label="About BelNet">
      <Header>
        <BackButton
          type="button"
          onClick={() => dispatch(closeAbout())}
          aria-label="Back"
        >
          <BackArrow color={theme.appLogContentColor} />
        </BackButton>
        <HeaderTitle>
          About <HeaderBelnet>BelNet</HeaderBelnet>
        </HeaderTitle>
      </Header>
        <Body>
          <Para>
            BelNet is a decentralized VPN service built on top of the Beldex Network. The BelNet dVPN utilizes Beldex masternodes to route your connection.
          </Para>
          <br/>
          <Para>A unique onion routing protocol is used to encrypt and route your data.</Para>
          <br/>
          <Heading>What are exit nodes?</Heading>
          <Para>Exit nodes on the Beldex network helps you browse the internet without exposing your IP address. They also hide your geographical location.</Para>
          <br/>
          <Para>BelNet has several uses and chief among them are,</Para>
          <ListContainer>
            <List>
              <ListHeading>Unblocking content:</ListHeading> Certain websites may be blocked in your region. BelNet can be used to unblock these websites. For example, a streaming platform may be restricted in your region. With BelNet, you can unblock this website, pay for the streaming service and enjoy watching the content that you love!
            </List>
            <br/>
            <List>
              <ListHeading>Masking your IP & Location:</ListHeading> The websites that you visit only see the exit node’s IP address while your IP remains concealed. It is also hidden from your Internet Service Provider (ISP), mobile network operator, and even prying regulators. Your online activity remains truly anonymous!
            </List>
            <br/>
            <List>
            <ListHeading>Security:</ListHeading> You are protected from hackers and malicious actors that try to steal your information. Since all data about you remains private when you’re browsing, there’s very little window of opportunity for bad actors to pilfer your personal and private information.
            </List>
            <br/>
            <List>
            <ListHeading>Protects your identity:</ListHeading> Masking your IP also protects your identity online. Your browsing history, purchase history, and any financial information is only available to you. That means, no more cookies, trackers, and relevant ads that pursue you no matter where you go.
            </List>
            <br/>
          </ListContainer>
          <Heading>Does BelNet block ads?</Heading>
          <Para>BelNet conceals your IP. Thus, your browsing history remains private to the destination website and third parties. However, you may still be shown ads that aren’t relevant to your browsing history.</Para>
          <br/>
          <Heading>Where are the current exit nodes located?</Heading>
          <Para>There are currently three active exit nodes maintained by the Beldex foundation. They are located in the Netherlands (2) and France (1).</Para>
          <br/>
          <Heading>Can you set up an exit node?</Heading>
          <Para>Yes, anyone can set up an exit node. Check the <Anchor onClick={() => openExternalLink("https://belnet.beldex.io/")}>BelNet</Anchor> website for complete documentation on how to set up an exit node.</Para>
          <br/>
          <Para>You can also find the setup guide under <Anchor onClick={() => openExternalLink("https://docs.beldex.io/belnet/exit-node-setup-guide")}>Beldex docs.</Anchor></Para>
          <br/>
          <Para>Exit node contributors will be rewarded and their node will be added to the BelNet app. To add your exit node to the BelNet app, reach out to <Anchor href="mailto:outreach@beldex.io">outreach@beldex.io</Anchor></Para>
          <br/>
          <Heading>What are MN Apps?</Heading>
          <Para>MN Apps are decentralized applications hosted on BelNet.</Para>
          <br/>
          <Para>MN Apps are privacy preserving applications and do not collect or reveal any personal information about the user.</Para>
          <br/>
          <Para>They can be accessed only by connecting to BelNet.</Para>
          <br/>
          <Para>Below is a sample MNApp that you can access by enabling BelNet:</Para>
          <br/>
          <Para><Anchor onClick={() => openExternalLink("http://belnet.bdx/")}>http://belnet.bdx/</Anchor></Para>
          <br/>
          <Heading>What are BNS Names?</Heading>
          <Para>BNS stands for Beldex Name Service. BNS names are human readable domain names on BelNet. BNS is a censorship-free, decentralized, unstoppable domain name service. </Para>
          <br/>
          <Para>It has many utilities. For example, BNS names could be mapped to MN Apps to make them easily readable and discoverable.</Para>
          <br/>
          <Para>The Beldex team is researching the possibility of mapping BNS names to BChat IDs and your wallet address so you can send and receive messages as well as BDX with your BNS name.</Para>
          <br/>
          <Para>BNS names end with the top level domain .bdx</Para>
          <br/>
          <Para>Example: yourname.bdx</Para>
          <br/>
          <Heading>Credits:</Heading>
          <Para>BelNet uses several protocols that were designed by the open source projects Tor, I2P, and Lokinet.</Para>
          <br/>
        </Body>
    </Screen>
  );
};
