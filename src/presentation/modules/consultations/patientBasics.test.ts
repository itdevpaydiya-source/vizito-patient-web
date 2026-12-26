import {describe,expect,it} from 'vitest';
import {missingBasics} from './patientBasics';

describe('details the doctor needs before a prescription',()=>{
 it('asks for nothing while the profile is loading or when both are there',()=>{
  expect(missingBasics({})).toEqual([]);
  expect(missingBasics({dateOfBirth:'1990-05-15',gender:'Female'})).toEqual([]);
 });
 it('asks for exactly what is missing',()=>{
  expect(missingBasics({dateOfBirth:null,gender:''})).toEqual(['date of birth','gender']);
  expect(missingBasics({dateOfBirth:'1990-05-15',gender:null})).toEqual(['gender']);
  expect(missingBasics({dateOfBirth:null,gender:'Male'})).toEqual(['date of birth']);
 });
});
