<?php
// Flat (/run/lib) or nested (../lib) layout.
$wdBootstrap = null;
foreach (array(__DIR__ . '/lib/bootstrap.php', dirname(__DIR__) . '/lib/bootstrap.php') as $wdCandidate) {
    if (is_file($wdCandidate)) {
        $wdBootstrap = $wdCandidate;
        break;
    }
}
if ($wdBootstrap === null) {
    header('HTTP/1.1 500 Internal Server Error');
    header('Content-Type: text/plain; charset=utf-8');
    echo "Missing lib/bootstrap.php under this folder or its parent.\n";
    exit;
}
require_once $wdBootstrap;

$bootstrapKey = wd_bootstrap_keys_if_needed();
$user = wd_current_user();
$publicRead = wd_public_read_enabled();
$forceSignin = isset($_GET['signin']);

$loginError = '';
$loginLocked = false;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $key = isset($_POST['key']) ? $_POST['key'] : '';
    $result = wd_try_login($key);
    if (!empty($result['ok'])) {
        header('Location: ' . (WD_BASE_PATH === '' ? './' : WD_BASE_PATH . '/'));
        exit;
    }
    $loginError = isset($result['detail']) ? $result['detail'] : 'That key is not valid.';
    $loginLocked = isset($result['error']) && $result['error'] === 'locked';
    $forceSignin = true;
} else {
    $lock = wd_login_lock_status();
    if ($lock !== null) {
        $loginError = $lock['detail'];
        $loginLocked = true;
    }
}

if ($user !== null || ($publicRead && !$forceSignin && $_SERVER['REQUEST_METHOD'] !== 'POST')) {
    $html = file_get_contents(__DIR__ . '/dashboard.html');
    if ($html === false) {
        header('HTTP/1.1 500 Internal Server Error');
        echo 'Missing dashboard.html';
        exit;
    }
    $base = WD_BASE_PATH;
    $html = str_replace('__WD_BASE__', htmlspecialchars($base, ENT_QUOTES, 'UTF-8'), $html);
    header('Content-Type: text/html; charset=utf-8');
    echo $html;
    exit;
}
$assetBase = htmlspecialchars(WD_BASE_PATH, ENT_QUOTES, 'UTF-8');
$brand = wd_settings_for_api();
$siteEyebrow = htmlspecialchars($brand['site_eyebrow'], ENT_QUOTES, 'UTF-8');
$siteTitle = htmlspecialchars($brand['site_title'], ENT_QUOTES, 'UTF-8');
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?php echo $siteTitle; ?> — sign in</title>
  <link rel="stylesheet" href="<?php echo $assetBase; ?>/assets/style.css">
  <style>
    .login-shell {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .login-card {
      width: min(420px, 100%);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 18px;
      box-shadow: var(--shadow);
      padding: 28px 24px;
    }
    .login-card h1 {
      margin: 4px 0 8px;
      font-family: Georgia, "Iowan Old Style", Palatino, serif;
      font-weight: 500;
      font-size: 28px;
    }
    .login-card label {
      display: block;
      margin: 16px 0 8px;
      font-size: 14px;
    }
    .login-card input[type=password],
    .login-card input[type=text] {
      width: 100%;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      font: inherit;
    }
    .login-card button {
      margin-top: 18px;
      width: 100%;
      border: 0;
      border-radius: 999px;
      padding: 12px 18px;
      background: var(--line);
      color: #fff;
      font: inherit;
      cursor: pointer;
    }
    .login-error { color: var(--rust); margin-top: 12px; }
    .bootstrap-note {
      margin-top: 16px;
      padding: 12px;
      background: #fff7e8;
      border-radius: 12px;
      font-size: 13px;
      word-break: break-all;
    }
  </style>
</head>
<body>
  <div class="login-shell">
    <form class="login-card" method="post" action="">
      <p class="eyebrow"><?php echo $siteEyebrow; ?></p>
      <h1><?php echo $siteTitle; ?></h1>
      <p class="hint"><?php echo $publicRead
        ? 'Sign in with an access key for write or admin actions. Public viewing is already enabled.'
        : 'Enter an access key. It is remembered on this device until the key is changed or removed.'; ?></p>
      <label>Access key
        <input name="key" type="password" autocomplete="current-password" required autofocus<?php echo $loginLocked ? ' disabled' : ''; ?>>
      </label>
      <button type="submit"<?php echo $loginLocked ? ' disabled' : ''; ?>>Continue</button>
      <?php if ($loginError !== '') { ?>
        <p class="login-error"><?php echo htmlspecialchars($loginError, ENT_QUOTES, 'UTF-8'); ?></p>
      <?php } ?>
      <?php if ($bootstrapKey !== null) { ?>
        <div class="bootstrap-note">
          <strong>Bootstrap admin key</strong> (save now; also written to storage/BOOTSTRAP_KEY.txt):
          <div><?php echo htmlspecialchars($bootstrapKey, ENT_QUOTES, 'UTF-8'); ?></div>
        </div>
      <?php } ?>
      <?php if ($publicRead) { ?>
        <p class="hint" style="margin-top:16px;text-align:center">
          <a href="<?php echo $assetBase === '' ? './' : htmlspecialchars($assetBase . '/', ENT_QUOTES, 'UTF-8'); ?>">Continue without signing in</a>
        </p>
      <?php } ?>
    </form>
  </div>
</body>
</html>
