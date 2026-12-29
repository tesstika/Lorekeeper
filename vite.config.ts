import {defineConfig} from 'vite'
export default defineConfig({server:{proxy:{'/api':'http://127.0.0.1:3000','/media':'http://127.0.0.1:3000'}}, build:{assetsInlineLimit:0,rolldownOptions:{output:{codeSplitting:{groups:[{name:'markdown',test:/node_modules[\\/](marked|dompurify|highlight\.js)[\\/]/}]}}}}})
