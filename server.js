// Optional local launcher. PHP handles the API, sessions and page under one origin.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const xampp = path.join(path.parse(__dirname).root, 'xampp', 'php', 'php.exe');
const php = process.env.PHP_BINARY || (fs.existsSync(xampp) ? xampp : 'php');
const server = spawn(php, ['-S', '127.0.0.1:3000', 'router.php'], {
  cwd: __dirname,
  stdio: 'inherit'
});
server.on('error', error => {
  console.error('Unable to start PHP. Set PHP_BINARY or start XAMPP.', error.message);
  process.exitCode = 1;
});
server.on('exit', code => { process.exitCode = code ?? 0; });
