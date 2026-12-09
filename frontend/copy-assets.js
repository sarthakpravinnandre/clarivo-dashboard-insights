const fs = require('fs');
const path = require('path');

// Copy static assets to build directory
const assets = [
    'logo.jpg',
    'Clar.jpg', 
    'favicon-16x16.png',
    'favicon-32x32.png',
    'apple-touch-icon.png'
];

const publicDir = path.join(__dirname, 'public');
const buildDir = path.join(__dirname, 'build');

// Ensure build directory exists
if (!fs.existsSync(buildDir)) {
    fs.mkdirSync(buildDir, { recursive: true });
}

assets.forEach(asset => {
    const src = path.join(publicDir, asset);
    const dest = path.join(buildDir, asset);
    
    if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
        console.log(`✓ Copied ${asset} to build directory`);
    } else {
        console.log(`⚠ Asset not found: ${asset}`);
    }
});

console.log('Asset copying completed!');