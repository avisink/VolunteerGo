import { Link } from 'react-router-dom';
import { isEnabled } from '../../config/featureFlags';

// A link to /public-profile/:uid. While the publicProfiles flag is off it renders the same
// content in a plain <span> (same className), so lists still show the person but nothing
// links to a page that's switched off (FEATURE_FLAGS.md).
function ProfileLink({ uid, children, ...props }) {
  if (!isEnabled('publicProfiles')) return <span {...props}>{children}</span>;
  return <Link to={`/public-profile/${uid}`} {...props}>{children}</Link>;
}

export default ProfileLink;
