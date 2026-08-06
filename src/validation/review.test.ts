import{describe,expect,it}from'vitest';import{reviewSchema}from'./review';
const valid={title:'Useful device',review_text:'I used this every morning for two weeks and the controls remained reliable.'}
describe('review validation',()=>{
  it.each([1,2,3,4,5])('accepts numeric rating %i',rating=>expect(reviewSchema.safeParse({...valid,rating}).success).toBe(true))
  it('shows a friendly missing-rating message',()=>{const result=reviewSchema.safeParse(valid);expect(result.success).toBe(false);if(!result.success)expect(result.error.issues[0].message).toBe('Please select a rating from 1 to 5.')})
  it.each([0,1.5,6,'4'])('rejects invalid rating %s',rating=>expect(reviewSchema.safeParse({...valid,rating}).success).toBe(false))
  it('rejects short reviews',()=>expect(reviewSchema.safeParse({rating:5,title:'Great',review_text:'Good'}).success).toBe(false))
})
