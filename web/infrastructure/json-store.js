const fs = require('fs');
const path = require('path');

/** 書きかけのファイルが残らないよう、一時ファイルに書いてから置き換える。 */
function createJsonStore(file) {
  return {
    load() {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn(`設定ファイルを読めません: ${error.message}`);
        return null;
      }
    },
    save(value) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
      fs.renameSync(temporary, file);
    },
  };
}

module.exports = { createJsonStore };
