import {createRuntime} from './runtime';
Object.assign(globalThis, {gecko: createRuntime()});
